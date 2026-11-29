const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const db = require("../database/database");
const config = require("../config");
const { unix, formatDuration, weekKey, embed } = require("../utils");

function openSession(userId) {
  return db.prepare("SELECT * FROM attendance_sessions WHERE user_id=? AND clock_out IS NULL ORDER BY id DESC LIMIT 1").get(userId);
}

function clockIn(userId) {
  if (openSession(userId)) return { ok: false, reason: "already_in" };
  const now = unix();
  const info = db.prepare("INSERT INTO attendance_sessions (user_id, clock_in, week_key) VALUES (?, ?, ?)")
    .run(userId, now, weekKey(now * 1000));
  return { ok: true, id: info.lastInsertRowid, at: now };
}

function clockOut(userId) {
  const session = openSession(userId);
  if (!session) return { ok: false, reason: "not_in" };
  const now = unix();
  const duration = Math.max(0, now - session.clock_in);
  db.prepare("UPDATE attendance_sessions SET clock_out=?, duration_seconds=? WHERE id=?")
    .run(now, duration, session.id);
  return { ok: true, duration, session };
}

function weeklyTotal(userId, key = weekKey()) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(
      CASE WHEN duration_seconds IS NOT NULL THEN duration_seconds
           WHEN clock_out IS NULL THEN MAX(0, strftime('%s','now') - clock_in)
           ELSE 0 END
    ),0) AS total
    FROM attendance_sessions WHERE user_id=? AND week_key=?
  `).get(userId, key);
  return Number(row.total || 0);
}

function buildPanel() {
  return {
    embeds: [embed("📋 PONTAJ", "Folosește butoanele de mai jos pentru a intra sau ieși din pontaj.")],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("attendance:in").setLabel("Intră în pontaj").setStyle(ButtonStyle.Success).setEmoji("🟢"),
      new ButtonBuilder().setCustomId("attendance:out").setLabel("Ieși din pontaj").setStyle(ButtonStyle.Danger).setEmoji("🔴"),
      new ButtonBuilder().setCustomId("attendance:me").setLabel("Pontajul meu").setStyle(ButtonStyle.Secondary).setEmoji("📊")
    )]
  };
}

async function handle(interaction) {
  if (!interaction.isButton()) return false;
  if (!interaction.customId.startsWith("attendance:")) return false;

  // Restricționare pe Serverul Dedicat de Pontaj
  if (config.pontajGuildId && interaction.guildId !== config.pontajGuildId) {
    await interaction.reply({
      content: "⚠️ Funcționalitatea de pontaj nu este disponibilă pe acest server.",
      ephemeral: true
    });
    return true;
  }

  // Restricționare opțională pe Canalul Dedicat de Pontaj
  if (config.pontajChannelId && interaction.channelId !== config.pontajChannelId) {
    await interaction.reply({
      content: `⚠️ Pontajul poate fi folosit doar în canalul <#${config.pontajChannelId}>.`,
      ephemeral: true
    });
    return true;
  }

  const action = interaction.customId.split(":")[1];
  if (action === "in") {
    const r = clockIn(interaction.user.id);
    return interaction.reply({ content: r.ok ? "🟢 Ai intrat în pontaj." : "⚠️ Ești deja în pontaj.", ephemeral: true });
  }
  if (action === "out") {
    const r = clockOut(interaction.user.id);
    return interaction.reply({ content: r.ok ? `🔴 Ai ieșit din pontaj. Durată: **${formatDuration(r.duration)}**.` : "⚠️ Nu ai un pontaj activ.", ephemeral: true });
  }
  if (action === "me") {
    return interaction.reply({ content: `📊 Totalul tău în săptămâna curentă: **${formatDuration(weeklyTotal(interaction.user.id))}**.`, ephemeral: true });
  }
  return false;
}
module.exports = { buildPanel, handle, clockIn, clockOut, weeklyTotal };
