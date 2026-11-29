const { 
  EmbedBuilder, 
  ActionRowBuilder, 
  ButtonBuilder, 
  ButtonStyle, 
  ModalBuilder, 
  TextInputBuilder, 
  TextInputStyle, 
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ChannelType, 
  PermissionFlagsBits,
  MessageFlags
} = require("discord.js");
const fs = require("fs");
const path = require("path");
const { createTranscript, ExportReturnType } = require("discord-html-transcripts");
const db = require("../database/database");
const config = require("../config");

const TRANSCRIPTS_DIR = path.join(__dirname, "../../data/transcripts");

function transcriptPath(ticketId) {
  return path.join(TRANSCRIPTS_DIR, "ticket-" + ticketId + ".html");
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + (minutes === 1 ? " minute" : " minutes");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + (hours === 1 ? " hour" : " hours");
  const days = Math.floor(hours / 24);
  return days + (days === 1 ? " day" : " days");
}

function formatDate(unixSeconds) {
  const date = new Date(unixSeconds * 1000);
  const day = date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "Europe/Bucharest" });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Europe/Bucharest" });
  return day + " " + time.replace(/\u202f/g, " ");
}

async function saveTranscript(channel, ticketId) {
  if (!config.tickets?.transcript) return;
  try {
    const buffer = await createTranscript(channel, { returnType: ExportReturnType.Buffer });
    fs.mkdirSync(TRANSCRIPTS_DIR, { recursive: true });
    fs.writeFileSync(transcriptPath(ticketId), buffer);
  } catch (err) {
    console.error("[Ticket Transcript Error]:", err.message);
  }
}

async function notifyTicketClosed(client, ticketId) {
  const ticket = db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticketId);
  if (!ticket) return;

  const typeConfig = (config.tickets?.types || []).find(t => (t.slug || t.value) === ticket.type);
  const typeName = typeConfig ? (typeConfig.name || typeConfig.label) : ticket.type;
  const responseText = ticket.claimed_at ? formatDuration(ticket.claimed_at - ticket.created_at) : "—";

  const embed = new EmbedBuilder()
    .setTitle("Your ticket has been closed")
    .addFields(
      { name: "Ticket", value: typeName + " #" + ticket.id },
      { name: "Created at", value: formatDate(ticket.created_at) },
      { name: "Closed at", value: formatDate(ticket.closed_at) + " (after " + formatDuration(ticket.closed_at - ticket.created_at) + ")" },
      { name: "Response time", value: responseText },
      { name: "Closed by", value: "<@" + ticket.resolved_by + ">" }
    )
    .setFooter({ text: "Discord Tickets by Vibe_Agent" })
    .setColor(0x5865F2)
    .setTimestamp();

  const components = [];
  if (config.tickets?.transcript) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket:transcript:" + ticket.id).setLabel("Transcript").setStyle(ButtonStyle.Primary).setEmoji("📄")
    ));
  }

  const user = await client.users.fetch(ticket.user_id).catch(() => null);
  if (!user) return;
  await user.send({ embeds: [embed], components }).catch(() => {});
}

async function finalizeClosedTicket(client, channel) {
  const ticket = db.prepare("SELECT id FROM tickets WHERE channel_id = ?").get(channel.id);
  if (!ticket) return;
  await saveTranscript(channel, ticket.id);
  await notifyTicketClosed(client, ticket.id);
}

function isStaff(member) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;

  const staffRoles = Array.isArray(config.roles?.staff) 
    ? config.roles.staff 
    : [config.roles?.staff].filter(Boolean);

  return staffRoles.some(roleId => member.roles.cache.has(roleId));
}

async function sendTicketLog(client, embed) {
  try {
    const channelId = config.channels?.ticketLogs || "1547320150275915836";
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (channel && channel.isTextBased()) {
      await channel.send({ embeds: [embed] });
    }
  } catch (err) {
    console.error("[Ticket Log Error]:", err.message);
  }
}

function panel() {
  const embed = new EmbedBuilder()
    .setTitle("🎫 Centru Suport & Asistență")
    .setDescription("Dacă ai nevoie de ajutor sau dorești să deschizi o solicitare, apasă pe butonul de mai jos.")
    .setColor(0x0099ff);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("ticket:open_modal")
      .setLabel("Deschide Ticket")
      .setStyle(ButtonStyle.Primary)
      .setEmoji("📩")
  );

  return { embeds: [embed], components: [row] };
}

async function handle(interaction) {
  // 1. PASUL 1: Apăsare "Deschide Ticket" -> Meniu de Selecție din config.tickets.types
  if (interaction.isButton() && interaction.customId === "ticket:open_modal") {
    const oneDayAgo = Math.floor(Date.now() / 1000) - 86400;
    const countRow = db.prepare(`
      SELECT COUNT(*) as count FROM tickets 
      WHERE user_id = ? AND created_at >= ?
    `).get(interaction.user.id, oneDayAgo);

    if (countRow && countRow.count >= 3) {
      return interaction.reply({
        content: "⚠️ Ai atins limita maximă de **3 ticket-uri** create în ultimele 24 de ore. Te rugăm să aștepți înainte de a deschide altul.",
        flags: MessageFlags.Ephemeral
      });
    }

    const types = config.tickets?.types || [];
    if (types.length === 0) {
      return interaction.reply({
        content: "❌ Nu sunt configurate tipuri de ticket în sistem.",
        flags: MessageFlags.Ephemeral
      });
    }

    const selectOptions = types.map(t => {
      const option = new StringSelectMenuOptionBuilder()
        .setLabel(t.name || t.label || t.slug)
        .setValue(t.slug || t.value);

      if (t.emoji) {
        option.setEmoji(t.emoji);
      }

      return option;
    });

    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId("ticket:select_type")
      .setPlaceholder("Alege tipul solicitării...")
      .addOptions(selectOptions);

    const row = new ActionRowBuilder().addComponents(selectMenu);

    return interaction.reply({
      content: "Te rugăm să selectezi tipul solicitării din meniul de mai jos:",
      components: [row],
      flags: MessageFlags.Ephemeral
    });
  }

  // 2. PASUL 2: Selecție opțiune -> Modal Formular
  if (interaction.isStringSelectMenu() && interaction.customId === "ticket:select_type") {
    const selectedSlug = interaction.values[0];

    const modal = new ModalBuilder()
      .setCustomId("ticket:submit:" + selectedSlug)
      .setTitle("Solicitare Suport");

    const reasonInput = new TextInputBuilder()
      .setCustomId("ticket_reason")
      .setLabel("Care este problema / motivul solicitării?")
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
    return interaction.showModal(modal);
  }

  // 3. PASUL 3: Submit Modal -> Creare canal & Salvare în DB
  if (interaction.isModalSubmit() && interaction.customId.startsWith("ticket:submit:")) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const ticketSlug = interaction.customId.split(":")[2] || "general";
    const reason = interaction.fields.getTextInputValue("ticket_reason");
    const guild = interaction.guild;

    const typeConfig = (config.tickets?.types || []).find(t => (t.slug || t.value) === ticketSlug);
    const emojiStr = (typeConfig && typeConfig.emoji) ? typeConfig.emoji + " " : "";
    const nameStr = typeConfig ? (typeConfig.name || typeConfig.label) : ticketSlug;
    const typeLabel = emojiStr + nameStr;

    const permissionOverwrites = [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { 
        id: interaction.user.id, 
        allow: [
          PermissionFlagsBits.ViewChannel, 
          PermissionFlagsBits.SendMessages, 
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks
        ] 
      }
    ];

    const staffRoles = Array.isArray(config.roles?.staff) 
      ? config.roles.staff 
      : [config.roles?.staff].filter(Boolean);

    for (const roleId of staffRoles) {
      if (roleId && guild.roles.cache.has(roleId)) {
        permissionOverwrites.push({
          id: roleId,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]
        });
      }
    }

    try {
      const channel = await guild.channels.create({
        name: "ticket-" + interaction.user.username,
        type: ChannelType.GuildText,
        parent: config.channels?.ticketCategory || null,
        permissionOverwrites
      });

      db.prepare(`
        INSERT INTO tickets (channel_id, user_id, status, type, created_at)
        VALUES (?, ?, 'open', ?, ?)
      `).run(channel.id, interaction.user.id, ticketSlug, Math.floor(Date.now() / 1000));

      const ticketEmbed = new EmbedBuilder()
        .setTitle("🎫 Ticket Suport — " + interaction.user.tag)
        .addFields(
          { name: "Solicitant", value: "<@" + interaction.user.id + ">", inline: true },
          { name: "Tip Solicitare", value: typeLabel, inline: true },
          { name: "Motiv", value: reason },
          { name: "📷 Fișiere / Poze", value: "Te rugăm să încarci direct în acest canal cele **3 poze/dovezi** necesare pentru procesarea solicitării." }
        )
        .setColor(0x57F287)
        .setTimestamp();

      const actionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket:claim").setLabel("Preluat Solicitare").setStyle(ButtonStyle.Success).setEmoji("✋"),
        new ButtonBuilder().setCustomId("ticket:close").setLabel("Închide Ticket").setStyle(ButtonStyle.Danger).setEmoji("🔒")
      );

      await channel.send({ content: "<@" + interaction.user.id + ">", embeds: [ticketEmbed], components: [actionRow] });

      const logEmbed = new EmbedBuilder()
        .setTitle("🟢 Ticket Nou Creat")
        .addFields(
          { name: "Canal", value: "<#" + channel.id + "> (`#" + channel.name + "`)", inline: true },
          { name: "Utilizator", value: "<@" + interaction.user.id + "> (" + interaction.user.tag + ")", inline: true },
          { name: "Tip", value: typeLabel, inline: true },
          { name: "Motiv", value: reason }
        )
        .setColor(0x2ECC71)
        .setTimestamp();

      await sendTicketLog(interaction.client, logEmbed);

      return interaction.editReply({ content: "✅ Ticket-ul tău a fost creat: <#" + channel.id + ">" });
    } catch (err) {
      console.error("[Ticket Creation Error]:", err);
      return interaction.editReply({ content: "❌ A apărut o eroare la crearea canalului de ticket." });
    }
  }

  // 3b. BUTON "TRANSCRIPT" DIN MESAJUL PRIVAT (doar autorul ticketului)
  if (interaction.isButton() && interaction.customId.startsWith("ticket:transcript:")) {
    const ticketId = interaction.customId.split(":")[2];
    const ticket = db.prepare("SELECT user_id FROM tickets WHERE id = ?").get(ticketId);

    if (!ticket || ticket.user_id !== interaction.user.id) {
      return interaction.reply({ content: "❌ Nu ai acces la acest transcript.", flags: MessageFlags.Ephemeral });
    }

    const filePath = transcriptPath(ticketId);
    if (!fs.existsSync(filePath)) {
      return interaction.reply({ content: "❌ Transcriptul nu mai este disponibil." });
    }

    return interaction.reply({ content: "📄 Transcriptul ticketului #" + ticketId + ":", files: [filePath] });
  }

  // 4. PRELUARE TICKET (Claim — Doar Staff)
  if (interaction.isButton() && interaction.customId === "ticket:claim") {
    if (!isStaff(interaction.member)) {
      return interaction.reply({
        content: "❌ Nu ai permisiunea necesară (Rol Staff) pentru a prelua acest ticket.",
        flags: MessageFlags.Ephemeral
      });
    }

    db.prepare("UPDATE tickets SET status='claimed', resolved_by=?, claimed_by=?, claimed_at=COALESCE(claimed_at, ?) WHERE channel_id=?")
      .run(interaction.user.id, interaction.user.id, Math.floor(Date.now() / 1000), interaction.channel.id);

    await interaction.reply({ content: "✋ Solicitarea a fost preluată de <@" + interaction.user.id + ">." });

    const logEmbed = new EmbedBuilder()
      .setTitle("🟡 Ticket Preluat")
      .addFields(
        { name: "Canal", value: "<#" + interaction.channel.id + "> (`#" + interaction.channel.name + "`)", inline: true },
        { name: "Preluat de", value: "<@" + interaction.user.id + "> (" + interaction.user.tag + ")", inline: true }
      )
      .setColor(0xF1C40F)
      .setTimestamp();

    await sendTicketLog(interaction.client, logEmbed);
    return true;
  }

  // 5. APĂSARE "ÎNCHIDE TICKET"
  if (interaction.isButton() && interaction.customId === "ticket:close") {
    const channelName = interaction.channel.name;
    const ticketRecord = db.prepare("SELECT user_id, status FROM tickets WHERE channel_id = ?").get(interaction.channel.id);
    const isOwner = ticketRecord && ticketRecord.user_id === interaction.user.id;

    if (!isStaff(interaction.member) && !isOwner) {
      return interaction.reply({
        content: "❌ Doar membrii din Staff sau autorul solicitării pot închide acest ticket.",
        flags: MessageFlags.Ephemeral
      });
    }

    // Solicitantul închide FĂRĂ ca ticketul să fi fost preluat
    if (isOwner && ticketRecord.status !== "claimed") {
      const modal = new ModalBuilder()
        .setCustomId("ticket:close_reason_modal")
        .setTitle("Motiv Închidere Solicitare");

      const closeReasonInput = new TextInputBuilder()
        .setCustomId("close_reason")
        .setLabel("De ce închizi ticketul fără preluare?")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(closeReasonInput));
      return interaction.showModal(modal);
    }

    // Închidere normală
    db.prepare(`
      UPDATE tickets SET status='closed', closed_at=?, resolved_by=? WHERE channel_id=?
    `).run(Math.floor(Date.now() / 1000), interaction.user.id, interaction.channel.id);

    await interaction.reply({ content: "🔒 Ticket-ul va fi închis și șters în 5 secunde..." });

    const logEmbed = new EmbedBuilder()
      .setTitle("🔴 Ticket Închis & Rezolvat")
      .addFields(
        { name: "Canal", value: "`#" + channelName + "`", inline: true },
        { name: "Închis/Rezolvat de", value: "<@" + interaction.user.id + "> (" + interaction.user.tag + ")", inline: true }
      )
      .setColor(0xE74C3C)
      .setTimestamp();

    await sendTicketLog(interaction.client, logEmbed);
    await finalizeClosedTicket(interaction.client, interaction.channel);

    setTimeout(() => {
      interaction.channel.delete().catch(() => {});
    }, 5000);
    return true;
  }

  // 6. MODAL MOTIV ÎNCHIDERE (Când solicitantul renunță)
  if (interaction.isModalSubmit() && interaction.customId === "ticket:close_reason_modal") {
    const channelName = interaction.channel.name;
    const closeReason = interaction.fields.getTextInputValue("close_reason");

    db.prepare(`
      UPDATE tickets SET status='closed_unclaimed', closed_at=?, resolved_by=? WHERE channel_id=?
    `).run(Math.floor(Date.now() / 1000), interaction.user.id, interaction.channel.id);

    await interaction.reply({ content: "🔒 Ticket-ul a fost înregistrat ca nerezolvat și va fi șters în 5 secunde..." });

    const logEmbed = new EmbedBuilder()
      .setTitle("🔴 Ticket Închis & Nerezolvat (închis de solicitant)")
      .addFields(
        { name: "Canal", value: "`#" + channelName + "`", inline: true },
        { name: "Solicitant", value: "<@" + interaction.user.id + "> (" + interaction.user.tag + ")", inline: true },
        { name: "Motiv Închidere", value: closeReason }
      )
      .setColor(0x95A5A6)
      .setTimestamp();

    await sendTicketLog(interaction.client, logEmbed);
    await finalizeClosedTicket(interaction.client, interaction.channel);

    setTimeout(() => {
      interaction.channel.delete().catch(() => {});
    }, 5000);
    return true;
  }

  return false;
}

module.exports = { panel, handle };