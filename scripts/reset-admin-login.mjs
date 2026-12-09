import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function dataDir() {
  if (process.env.DATA_DIR) return path.resolve(process.env.DATA_DIR);
  const envFile = path.resolve('.env');
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const match = /^\s*DATA_DIR\s*=\s*(.+)\s*$/.exec(line);
      if (match) return path.resolve(match[1].trim());
    }
  }
  return path.resolve('.data');
}

const dir = dataDir();
const file = path.join(dir, 'app.db');
if (!fs.existsSync(file)) {
  console.error(`Banco não encontrado em ${file}`);
  process.exit(1);
}

const db = new DatabaseSync(file);
db.exec("DELETE FROM meta WHERE key IN ('admin_user', 'admin_password_hash')");
console.log(`Login do painel apagado em ${file}.`);
console.log('Abra /admin para cadastrar de novo.');
