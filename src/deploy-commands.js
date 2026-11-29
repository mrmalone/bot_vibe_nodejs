const { REST, Routes } = require("discord.js");
const config = require("./config");
const allCommands = require("./commands").commands;

(async () => {
  const rest = new REST({ version: "10" }).setToken(config.token);

  try {
    console.log("🧹 Step 1: Ștergere comenzi globale (pentru eliminarea dublurilor)...");
    await rest.put(Routes.applicationCommands(config.clientId), { body: [] });
    console.log("✅ Comenzile globale au fost șterse.");

    // 1. Pe Serverul Principal înregistrăm doar comenzile principale (fără cele de pontaj)
    if (config.guildId) {
      const mainCommands = allCommands.filter(
        c => !["pontaj", "pontaj-user", "attendance-panel"].includes(c.name)
      );

      await rest.put(
        Routes.applicationGuildCommands(config.clientId, config.guildId),
        { body: mainCommands }
      );
      console.log(`✅ [Server Principal] S-au înregistrat doar comenzile generale (${config.guildId})`);
    }

    // 2. Pe Serverul de Pontaj înregistrăm DOAR comenzile de pontaj
    if (config.pontajGuildId) {
      const pontajCommands = allCommands.filter(
        c => ["pontaj", "pontaj-user", "attendance-panel"].includes(c.name)
      );

      await rest.put(
        Routes.applicationGuildCommands(config.clientId, config.pontajGuildId),
        { body: pontajCommands }
      );
      console.log(`✅ [Server Pontaj] S-au înregistrat DOAR comenzile de pontaj (${config.pontajGuildId})`);
    }

    console.log("\n✨ Operațiune finalizată cu succes!");
  } catch (err) {
    console.error("❌ Eroare la actualizarea comenzilor:", err);
  }
})();