const { EmbedBuilder, AuditLogEvent } = require("discord.js");
const config = require("../config");

// Cache local pentru stocarea invitațiilor per server (cod -> utilizări)
const invitesCache = new Map();
// Cache local pentru Vanity URL (număr de utilizări)
const vanityCache = new Map();

async function cacheGuildInvites(guild) {
  try {
    const codeMap = new Map();
    const invites = await guild.invites.fetch().catch(() => null);
    if (invites) {
      invites.forEach((inv) => codeMap.set(inv.code, inv.uses));
    }
    invitesCache.set(guild.id, codeMap);

    // Salvare utilizări Vanity URL (dacă serverul are link custom)
    if (guild.features && guild.features.includes("VANITY_URL")) {
      const vanity = await guild.fetchVanityData().catch(() => null);
      if (vanity) {
        vanityCache.set(guild.id, vanity.uses);
      }
    }
  } catch (err) {
    // Ignorăm erorile de permisiuni
  }
}

async function initInvites(client) {
  try {
    for (const [, guild] of client.guilds.cache) {
      await cacheGuildInvites(guild);
    }
  } catch (err) {}
}

function userLink(id, tag) {
  return "[@" + tag + "](https://discord.com/users/" + id + ")";
}

async function send(guild, data) {
  if (!config.channels.serverLogs) return;
  const ch = guild.channels.cache.get(config.channels.serverLogs);
  if (!ch?.isTextBased()) return;
  const embed = new EmbedBuilder()
    .setColor(data.color || 0x5865F2)
    .setTitle(data.title)
    .setDescription(data.description || "")
    .setTimestamp();

  if (data.fields?.length) embed.addFields(data.fields);
  if (data.thumbnail) embed.setThumbnail(data.thumbnail);

  await ch.send({ embeds: [embed] }).catch(() => {});
}

async function messageDelete(message) {
  if (!config.logs.messageDeletes || !message.guild || message.author?.bot) return;
  
  const authorText = message.author ? message.author.toString() : "necunoscut";
  const contentText = message.content ? message.content.slice(0, 3500) : "*conținut indisponibil*";

  await send(message.guild, { 
    title: "🗑️ Mesaj șters", 
    description: "Autor: " + authorText + "\nCanal: " + message.channel.toString() + "\n\n" + contentText, 
    color: 0xED4245 
  });
}

async function messageUpdate(oldM, newM) {
  if (!config.logs.messageEdits || !newM.guild || newM.author?.bot || oldM.content === newM.content) return;
  
  const oldText = oldM.content ? oldM.content.slice(0, 1500) : "—";
  const newText = newM.content ? newM.content.slice(0, 1500) : "—";

  await send(newM.guild, { 
    title: "✏️ Mesaj editat", 
    description: "Autor: " + newM.author.toString() + "\nCanal: " + newM.channel.toString() + "\n\n**Vechi:** " + oldText + "\n**Nou:** " + newText 
  });
}

async function memberAdd(member) {
  if (!config.logs.memberJoin) return;

  let inviterText = "Necunoscut / Invitație Expirată";
  let inviteCode = "";

  try {
    const guild = member.guild;
    const newInvites = await guild.invites.fetch().catch(() => null);
    const cachedInvites = invitesCache.get(guild.id) || new Map();

    // 1. Verificăm mai întâi dacă s-a folosit Vanity URL (link-ul custom)
    if (guild.features && guild.features.includes("VANITY_URL")) {
      const currentVanity = await guild.fetchVanityData().catch(() => null);
      const previousVanityUses = vanityCache.get(guild.id) || 0;

      if (currentVanity && currentVanity.uses > previousVanityUses) {
        vanityCache.set(guild.id, currentVanity.uses);
        inviterText = "🔗 Link Custom Server (`discord.gg/" + currentVanity.code + "`)";
        inviteCode = currentVanity.code;
      }
    }

    // 2. Dacă nu a fost Vanity, căutăm în invitațiile normale
    if (!inviteCode && newInvites) {
      const usedInvite = newInvites.find((inv) => {
        const prevUses = cachedInvites.get(inv.code) || 0;
        return inv.uses > prevUses;
      });

      if (usedInvite) {
        if (usedInvite.inviter) {
          const inviterTag = usedInvite.inviter.tag || usedInvite.inviter.username;
          inviterText = "<@" + usedInvite.inviter.id + "> (" + inviterTag + ")";
        } else {
          inviterText = "Invitație de sistem / Necunoscut";
        }
        inviteCode = usedInvite.code;
      }

      // Actualizăm cache-ul
      const updatedMap = new Map();
      newInvites.forEach((inv) => updatedMap.set(inv.code, inv.uses));
      invitesCache.set(guild.id, updatedMap);
    }
  } catch (err) {
    console.error("[Logs] Eroare la verificarea invitației:", err.message);
  }

  const tag = member.user ? (member.user.tag || member.user.username) : "Utilizator";
  const codeSuffix = inviteCode ? " (`" + inviteCode + "`)" : "";
  const description = userLink(member.id, tag) + "\n**ID:** `" + member.id + "`\n**Invitat de:** " + inviterText + codeSuffix;

  await send(member.guild, { 
    title: "👋 Membru nou", 
    description: description, 
    color: 0x57F287 
  });
}

async function memberRemove(member) {
  if (!config.logs.memberLeave) return;

  const user = member.user;
  const displayName = user ? (user.tag || user.username) : "Utilizator necunoscut";

  await send(member.guild, { 
    title: "🚪 Membru ieșit", 
    description: userLink(member.id, displayName) + "\n**ID:** `" + member.id + "`", 
    color: 0xED4245 
  });
}

async function voiceUpdate(oldS, newS) {
  return;
}

function auditRoleIds(entry, key) {
  const change = entry.changes.find(item => item.key === key);
  const roles = change?.new ?? change?.old;
  if (!Array.isArray(roles)) return [];
  return roles.map(role => typeof role === "string" ? role : role?.id).filter(Boolean);
}

function sameIds(first, second) {
  return first.length === second.length && first.every(id => second.includes(id));
}

async function roleChangeActor(guild, memberId, added, removed) {
  const unknown = "Necunoscut (fără intrare de audit identificabilă; posibil onboarding Discord)";
  const auditLogs = await guild.fetchAuditLogs({
    limit: 10,
    type: AuditLogEvent.MemberRoleUpdate
  }).catch(err => {
    console.error("[Logs] Eroare la verificarea autorului modificării rolurilor:", err.message);
    return null;
  });

  if (!auditLogs) return unknown;

  const addedIds = [...added.keys()];
  const removedIds = [...removed.keys()];
  const entry = [...auditLogs.entries.values()].find(item => {
    const age = Date.now() - item.createdTimestamp;
    if (item.target?.id !== memberId || age < -5000 || age > 60_000) return false;
    const auditAddedIds = auditRoleIds(item, "$add");
    const auditRemovedIds = auditRoleIds(item, "$remove");
    return (auditAddedIds.length || auditRemovedIds.length)
      && sameIds(auditAddedIds, addedIds)
      && sameIds(auditRemovedIds, removedIds);
  });

  if (entry?.executor) return entry.executor.toString();
  if (entry) return "Discord (proces automat / onboarding)";
  return unknown;
}

async function memberUpdate(oldM, newM) {
  if (config.logs.nicknames && oldM.nickname !== newM.nickname) {
    const oldNick = oldM.nickname || oldM.user.username;
    const newNick = newM.nickname || newM.user.username;

    await send(newM.guild, { 
      title: "✏️ Nickname schimbat", 
      description: newM.user.toString() + "\n**Vechi:** " + oldNick + "\n**Nou:** " + newNick 
    });
  }

  if (config.logs.roles) {
    const added = newM.roles.cache.filter(r => !oldM.roles.cache.has(r.id));
    const removed = oldM.roles.cache.filter(r => !newM.roles.cache.has(r.id));

    if (added.size || removed.size) {
      const addedText = added.size ? added.map(r => r.toString()).join(", ") : "—";
      const removedText = removed.size ? removed.map(r => r.toString()).join(", ") : "—";
      const actor = await roleChangeActor(newM.guild, newM.id, added, removed);
      const color = added.size && removed.size ? 0x5865F2 : added.size ? 0x57F287 : 0xED4245;

      await send(newM.guild, { 
        title: "🎭 Modificare roluri",
        description: newM.user.toString() + "\n`" + newM.id + "`",
        fields: [
          { name: "🟢 Roluri acordate", value: addedText, inline: true },
          { name: "🔴 Roluri retrase", value: removedText, inline: true },
          { name: "🛠️ Modificat de", value: actor }
        ],
        color,
        thumbnail: newM.user.displayAvatarURL()
      });
    }
  }
}

async function audit(guild, title, action, targetId) {
  if (!config.logs.moderation) return;
  
  const logs = await guild.fetchAuditLogs({ limit: 5, type: action }).catch(() => null);
  const entry = logs?.entries.find(e => e.target?.id === targetId);
  const executorText = entry?.executor ? entry.executor.toString() : "necunoscut";
  const reasonText = entry?.reason ? entry.reason : "—";

  await send(guild, { 
    title: title, 
    description: "Țintă: <@" + targetId + ">\nExecutor: " + executorText + "\nMotiv: " + reasonText, 
    color: 0xED4245 
  });
}

module.exports = { 
  send, 
  messageDelete, 
  messageUpdate, 
  memberAdd, 
  memberRemove, 
  voiceUpdate, 
  memberUpdate, 
  audit, 
  initInvites, 
  cacheGuildInvites 
};