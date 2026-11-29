const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");
const { buildPanel } = require("./modules/attendance");
const verification = require("./modules/verification");
const tickets = require("./modules/tickets");
const db = require("./database/database");
const config = require("./config");
const { formatDuration, weekKey } = require("./utils");

module.exports = [
  new SlashCommandBuilder().setName("setup").setDescription("Instalează panourile botului").setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName("pontaj").setDescription("Afișează totalul săptămânal de pontaj"),
  new SlashCommandBuilder().setName("pontaj-user").setDescription("Afișează pontajul unui utilizator")
    .addUserOption(o => o.setName("user").setDescription("Utilizator").setRequired(true)),
  new SlashCommandBuilder().setName("admin-backup").setDescription("Execută un backup manual al bazei de date").setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder().setName("tickets-luna").setDescription("Statistici ticket-uri pentru luna curentă").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("ticket-panel").setDescription("Postează panoul de ticket-uri").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("verification-panel").setDescription("Postează panoul de verificare").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  new SlashCommandBuilder().setName("attendance-panel").setDescription("Postează panoul de pontaj").setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
].map(c => c.toJSON());

async function handle(interaction) {
  if (!interaction.isChatInputCommand()) return false;

  if (interaction.commandName === "setup") {
    const results = [];
    if (config.channels.attendance) {
      const c = interaction.guild.channels.cache.get(config.channels.attendance);
      if (c?.isTextBased()) await c.send(buildPanel()), results.push("pontaj");
    }
    if (config.channels.verification) {
      const c = interaction.guild.channels.cache.get(config.channels.verification);
      if (c?.isTextBased()) await c.send(verification.panel()), results.push("verificare");
    }
    if (config.channels.ticketPanel) {
      const c = interaction.guild.channels.cache.get(config.channels.ticketPanel);
      if (c?.isTextBased()) await c.send(tickets.panel()), results.push("ticket");
    }
    return interaction.reply({ content: `✅ Panouri instalate: ${results.join(", ") || "niciun canal configurat"}`, ephemeral: true });
  }

  if (interaction.commandName === "attendance-panel") {
    if (config.pontajGuildId && interaction.guildId !== config.pontajGuildId) {
      return interaction.reply({ content: "⚠️ Acest panou poate fi instalat doar pe serverul de pontaj.", ephemeral: true });
    }
    return interaction.channel.send(buildPanel()).then(() => interaction.reply({ content: "✅ Panou postat.", ephemeral: true }));
  }
  if (interaction.commandName === "verification-panel") {
    return interaction.channel.send(verification.panel()).then(() => interaction.reply({ content: "✅ Panou postat.", ephemeral: true }));
  }
  if (interaction.commandName === "ticket-panel") {
    return interaction.channel.send(tickets.panel()).then(() => interaction.reply({ content: "✅ Panou postat.", ephemeral: true }));
  }
  if (interaction.commandName === "pontaj") {
    if (config.pontajGuildId && interaction.guildId !== config.pontajGuildId) {
      return interaction.reply({ content: "⚠️ Comanda de pontaj este activă doar pe serverul dedicat.", ephemeral: true });
    }
    const rows = db.prepare(`
      SELECT user_id, SUM(CASE WHEN duration_seconds IS NOT NULL THEN duration_seconds ELSE MAX(0, strftime('%s','now')-clock_in) END) total
      FROM attendance_sessions WHERE week_key=? GROUP BY user_id ORDER BY total DESC
    `).all(weekKey());
    const text = rows.length ? rows.map((r,i)=>`${i+1}. <@${r.user_id}> — **${formatDuration(r.total)}**`).join("\n") : "Nu există pontaje în săptămâna curentă.";
    return interaction.reply({ content: `📊 **PONTAJ SĂPTĂMÂNAL**\n\n${text}` });
  }
  if (interaction.commandName === "pontaj-user") {
    if (config.pontajGuildId && interaction.guildId !== config.pontajGuildId) {
      return interaction.reply({ content: "⚠️ Comanda de pontaj este activă doar pe serverul dedicat.", ephemeral: true });
    }
    const user = interaction.options.getUser("user");
    const row = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN duration_seconds IS NOT NULL THEN duration_seconds ELSE MAX(0, strftime('%s','now')-clock_in) END),0) total
      FROM attendance_sessions WHERE user_id=? AND week_key=?
    `).get(user.id, weekKey());
    return interaction.reply({ content: `📊 ${user}: **${formatDuration(row.total)}** în săptămâna curentă.` });
  }
  if (interaction.commandName === "tickets-luna") {
    const start = new Date();
    start.setUTCDate(1); start.setUTCHours(0,0,0,0);
    const rows = db.prepare(`
      SELECT resolved_by, COUNT(*) count FROM tickets
      WHERE status='closed' AND closed_at >= ? AND resolved_by IS NOT NULL
      GROUP BY resolved_by ORDER BY count DESC
    `).all(Math.floor(start.getTime()/1000));
    const text = rows.length ? rows.map((r,i)=>`${i+1}. <@${r.resolved_by}> — **${r.count}** ticket(e)`).join("\n") : "Nu există ticket-uri rezolvate luna aceasta.";
    return interaction.reply({ content: `🎫 **TICKETE REZOLVATE LUNA CURENTĂ**\n\n${text}` });
  }
  return false;
}
module.exports = { commands: module.exports, handle };