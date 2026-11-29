require("dotenv").config();

const required = ["DISCORD_TOKEN", "CLIENT_ID", "GUILD_ID", "OWNER_USER_ID"];
for (const key of required) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
}

function bool(name, fallback = false) {
  const v = process.env[name];
  if (v === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

function list(name) {
  return (process.env[name] || "").split(",").map(s => s.trim()).filter(Boolean);
}

function ticketTypes() {
  return (process.env.TICKET_TYPES 
    ? process.env.TICKET_TYPES.split(",").map(item => {
        const [label, emoji, value] = item.split("|");
        return { label, emoji, value };
      })
    : [
        { label: "Întrebare", emoji: "❓", value: "question" },
        { label: "Problema", emoji: "⚠️", value: "problem" },
        { label: "Cerere", emoji: "📩", value: "request" },
        { label: "Reclamație", emoji: "📋", value: "complaint" }
      ])
}

module.exports = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  guildId: process.env.GUILD_ID,
  ownerUserId: process.env.OWNER_USER_ID,
  timezone: process.env.TIMEZONE || "Europe/Bucharest",
  databasePath: process.env.DATABASE_PATH || "./data/discord.sqlite",
  pontajGuildId: process.env.PONTAJ_GUILD_ID || process.env.GUILD_ID,
  pontajChannelId: process.env.PONTAJ_CHANNEL_ID,

  backup: {
        enabled: process.env.BACKUP_ENABLED === 'true',
        cronSchedule: process.env.BACKUP_CRON_SCHEDULE || '0 0 * * *',
        channelId: process.env.BACKUP_CHANNEL_ID,
        maxFiles: parseInt(process.env.BACKUP_MAX_FILES, 10) || 7
  },

  channels: {
    attendance: process.env.ATTENDANCE_CHANNEL_ID || null,
    attendanceLog: process.env.ATTENDANCE_LOG_CHANNEL_ID || null,
    verification: process.env.VERIFICATION_CHANNEL_ID || null,
    verificationMessage: process.env.VERIFICATION_MESSAGE_ID || null,
    serverLogs: process.env.SERVER_LOG_CHANNEL_ID || null,
    ticketPanel: process.env.TICKET_PANEL_CHANNEL_ID || null,
    ticketCategory: process.env.TICKET_CATEGORY_ID || null,
    ticketLogs: process.env.TICKET_LOG_CHANNEL_ID || null
  },

  roles: {
    member: process.env.ROLE_MEMBER_ID || null,
    unverified: process.env.ROLE_UNVERIFIED_ID || null,
    ticketStaff: process.env.TICKET_STAFF_ROLE_ID || null,
    staff: list("STAFF_ROLE_IDS")
  },

  attendance: {
    resetDay: process.env.ATTENDANCE_RESET_DAY || "MON",
    resetTime: process.env.ATTENDANCE_RESET_TIME || "00:00"
  },

  tickets: {
    transcript: bool("TICKET_TRANSCRIPT", true),
    deleteAfterClose: bool("TICKET_DELETE_AFTER_CLOSE", false),
    types: ticketTypes()
  },
  
  

  logs: {
    messages: bool("LOG_MESSAGES", true),
    messageEdits: bool("LOG_MESSAGE_EDITS", true),
    messageDeletes: bool("LOG_MESSAGE_DELETES", true),
    memberJoin: bool("LOG_MEMBER_JOIN", true),
    memberLeave: bool("LOG_MEMBER_LEAVE", true),
    moderation: bool("LOG_MODERATION", true),
    roles: bool("LOG_ROLES", true),
    nicknames: bool("LOG_NICKNAMES", true),
    voice: bool("LOG_VOICE", true)
  }
};
