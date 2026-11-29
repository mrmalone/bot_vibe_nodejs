# Discord Management Bot

Module incluse:
- pontaj cu butoane verde/roșu + statistici săptămânale
- server logs
- ticket system cu categorii, claim, close și statistici
- verificare membri
- SQLite local
- configurare prin `.env`

## Instalare Ubuntu

```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
sudo apt install -y nodejs sqlite3
node -v
npm -v
sqlite3 --version
```

În proiect:

```bash
npm install
cp .env.example .env
nano .env
npm run deploy
npm start
```

## Discord Developer Portal

Activează **Server Members Intent**, **Message Content Intent** și **Presence Intent** dacă vei adăuga ulterior funcții care au nevoie de ele. Botul trebuie să aibă permisiunile necesare pentru canalele configurate.

Nu pune niciodată tokenul real în GitHub sau în `.env.example`.
