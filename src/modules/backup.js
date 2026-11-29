const fs = require("fs");
const path = require("path");
const cron = require("node-cron");
const { ChannelType } = require("discord.js");
const config = require("../config");

// Calculează calea absolută către folderul 'backups' în rădăcina proiectului
const backupDir = path.resolve(process.cwd(), "backups");

function ensureDirExists() {
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
}

function cleanOldBackups() {
  try {
    const files = fs.readdirSync(backupDir)
      .filter(file => file.endsWith(".json"))
      .map(file => ({
        name: file,
        path: path.join(backupDir, file),
        time: fs.statSync(path.join(backupDir, file)).mtimeMs
      }))
      .sort((a, b) => b.time - a.time);

    const max = config.backup?.maxFiles || 7;
    if (files.length > max) {
      const toDelete = files.slice(max);
      for (const file of toDelete) {
        fs.unlinkSync(file.path);
        console.log(`[Backup] Șters backup vechi: ${file.name}`);
      }
    }
  } catch (err) {
    console.error("[Backup] Eroare la curățarea backup-urilor vechi:", err.message);
  }
}

async function fetchChannelMessages(channel, limit = 50) {
  if (!channel || !channel.isTextBased() || channel.type === ChannelType.GuildCategory) return [];
  try {
    const messages = await channel.messages.fetch({ limit });
    return messages.map(m => ({
      id: m.id,
      author: { id: m.author.id, tag: m.author.tag, bot: m.author.bot },
      content: m.content,
      pinned: m.pinned,
      createdAt: m.createdAt,
      embeds: m.embeds ? m.embeds.map(e => e.toJSON()) : [],
      attachments: m.attachments ? m.attachments.map(a => ({ name: a.name, url: a.url })) : []
    }));
  } catch (err) {
    return [];
  }
}

async function createBackup(client, guildId) {
  try {
    ensureDirExists();

    const targetGuildId = guildId || config.guildId;
    if (!targetGuildId) {
      console.error("[Backup] Niciun ID de server furnizat pentru backup.");
      return false;
    }

    // Încearcă preluarea din cache, altfel apelează API-ul Discord
    let guild = client.guilds.cache.get(targetGuildId);
    if (!guild) {
      guild = await client.guilds.fetch(targetGuildId).catch(() => null);
    }

    if (!guild) {
      console.error(`[Backup] Serverul cu ID-ul ${targetGuildId} nu a fost găsit.`);
      return false;
    }

    console.log(`[Backup] Generare backup pentru: "${guild.name}" (${guild.id})...`);

    // 1. Roluri
    const roles = guild.roles.cache
      .filter(r => !r.managed && r.id !== guild.id)
      .map(r => ({
        id: r.id,
        name: r.name,
        color: r.color,
        hoist: r.hoist,
        position: r.position,
        permissions: r.permissions.bitfield.toString(),
        mentionable: r.mentionable
      }));

    // 2. Canale
    const channels = [];
    const fetchedChannels = await guild.channels.fetch();

    for (const [, ch] of fetchedChannels) {
      if (!ch) continue;

      const permissionOverwrites = ch.permissionOverwrites?.cache?.map(p => ({
        id: p.id,
        type: p.type,
        allow: p.allow.bitfield.toString(),
        deny: p.deny.bitfield.toString()
      })) || [];

      const channelData = {
        id: ch.id,
        name: ch.name,
        type: ch.type,
        parentId: ch.parentId,
        position: ch.position,
        permissionOverwrites,
        topic: ch.topic || null,
        nsfw: ch.nsfw || false,
        rateLimitPerUser: ch.rateLimitPerUser || 0,
        bitrate: ch.bitrate || null,
        userLimit: ch.userLimit || null,
        messages: []
      };

      if (ch.isTextBased() && ch.type !== ChannelType.GuildCategory) {
        channelData.messages = await fetchChannelMessages(ch, 50);
      }

      channels.push(channelData);
    }

    // 3. Emojis
    const emojis = guild.emojis.cache.map(e => ({
      name: e.name,
      url: e.imageURL()
    }));

    const backupData = {
      guild: {
        id: guild.id,
        name: guild.name,
        iconURL: guild.iconURL(),
        verificationLevel: guild.verificationLevel,
        explicitContentFilter: guild.explicitContentFilter,
        afkTimeout: guild.afkTimeout,
        afkChannelId: guild.afkChannelId
      },
      createdAt: new Date().toISOString(),
      roles,
      channels,
      emojis
    };

    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const safeGuildName = guild.name.replace(/[^a-z0-9]/gi, "_");
    const backupFileName = `server_backup_${safeGuildName}_${timestamp}.json`;
    const backupPath = path.join(backupDir, backupFileName);

    fs.writeFileSync(backupPath, JSON.stringify(backupData, null, 2), "utf8");
    console.log(`[Backup] Fișier salvat cu succes: ${backupPath}`);

    cleanOldBackups();
    return true;

  } catch (err) {
    console.error("[Backup] Eroare la crearea backup-ului:", err);
    return false;
  }
}

function initBackupScheduler(client) {
  if (!config.backup?.enabled) {
    console.log("[Backup] Modulul de backup este dezactivat.");
    return;
  }

  console.log(`[Backup] Scheduler pornit. CRON Schedule: "${config.backup.cronSchedule}"`);
  cron.schedule(config.backup.cronSchedule, () => {
    createBackup(client);
  });
}

module.exports = { initBackupScheduler, createBackup };