const {
  Client, GatewayIntentBits, Partials, Events, ActivityType, PermissionFlagsBits
} = require("discord.js");
const config = require("./config");
const attendance = require("./modules/attendance");
const tickets = require("./modules/tickets");
const verification = require("./modules/verification");
const logs = require("./modules/logs");
const { initInvites } = require("./modules/logs");
const { initBackupScheduler, createBackup } = require('./modules/backup');
const commands = require("./commands");
require("./database/database");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // Necesar pentru guildMemberAdd
    GatewayIntentBits.GuildInvites, // Necesar pentru citirea invitațiilor
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildModeration
  ],
  partials: [Partials.Message, Partials.Channel, Partials.User]
});

client.once(Events.ClientReady, c => {
  console.log(`Logged in as ${c.user.tag}`);
  c.user.setActivity("management", { type: ActivityType.Watching });
  initBackupScheduler(client);
  initInvites(client);
  logs.initInvites(client);
});

client.on(Events.InteractionCreate, async interaction => {
  try {
    // Comanda de backup manual (Slash Command)
    if (interaction.isChatInputCommand() && interaction.commandName === 'admin-backup') {
      if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
        return interaction.reply({ content: '❌ Nu ai permisiunea de a executa un backup!', ephemeral: true });
      }
      await interaction.deferReply({ ephemeral: true });
      await createBackup(client);
      return interaction.editReply({ content: '✅ Procesul de backup manual a fost finalizat cu succes!' });
    }

    if (await attendance.handle(interaction)) return;
    if (await tickets.handle(interaction)) return;
    if (await verification.handle(interaction)) return;
    if (await commands.handle(interaction)) return;
    
  } catch (err) {
    console.error("Interaction error:", err);
    const payload = { content: "❌ A apărut o eroare. Verifică logurile botului.", ephemeral: true };
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
});

client.on(Events.MessageDelete, m => logs.messageDelete(m));
client.on(Events.MessageUpdate, (a,b) => logs.messageUpdate(a,b));
client.on(Events.GuildMemberAdd, m => logs.memberAdd(m));
client.on(Events.GuildMemberRemove, m => logs.memberRemove(m));
client.on(Events.VoiceStateUpdate, (a,b) => logs.voiceUpdate(a,b));
client.on(Events.GuildMemberUpdate, (a,b) => logs.memberUpdate(a,b));

client.on(Events.GuildBanAdd, ban => logs.audit(ban.guild, "🔨 Ban", 22, ban.user.id));
client.on(Events.GuildBanRemove, ban => logs.audit(ban.guild, "🔓 Unban", 23, ban.user.id));

process.on("unhandledRejection", console.error);
process.on("uncaughtException", console.error);

client.login(config.token);
