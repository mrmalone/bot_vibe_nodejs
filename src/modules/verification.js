const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const config = require("../config");
const { embed } = require("../utils");

function panel() {
  return {
    embeds: [embed("✅ VERIFICARE", "Pentru a primi acces la server, apasă butonul de mai jos.")],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("verification:verify").setLabel("Verifică-mă").setStyle(ButtonStyle.Success).setEmoji("✅")
    )]
  };
}

async function handle(interaction) {
  if (!interaction.isButton() || interaction.customId !== "verification:verify") return false;
  const member = interaction.member;
  if (config.roles.member) await member.roles.add(config.roles.member, "Discord verification");
  if (config.roles.unverified && member.roles.cache.has(config.roles.unverified)) await member.roles.remove(config.roles.unverified, "Discord verification");
  return interaction.reply({ content: "✅ Verificarea a fost finalizată. Ai primit rolul de membru.", ephemeral: true });
}

module.exports = { panel, handle };
