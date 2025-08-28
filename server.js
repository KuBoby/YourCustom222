/*
Порядок:
- cd server && npm i && npm run dev
- API: 
  GET  /api/health → {ok:true}
  POST /api/submissions → {answers:{7 полей}, specs:{...}} → {ok:true,id}
  GET  /api/submissions → последние 50 id+created_at
  GET  /api/submissions/:id → полная запись
- Хранение: SQLite ./data/database.sqlite и файл резервного копирования ./data/backup.jsonl
- Статика: из ../public
*/
const express = require('express');
const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();
const { nanoid } = require('nanoid');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');

const app = express();
const PORT = process.env.PORT || 8080;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.sqlite');
const BACKUP_FILE = path.join(DATA_DIR, 'backup.jsonl');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new sqlite3.Database(DB_FILE);
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    user_agent TEXT,
    answers_json TEXT NOT NULL,
    specs_json TEXT NOT NULL
  )`);
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: true, credentials: false }));
app.use(express.json({ limit: '200kb' }));
app.use(morgan('tiny'));

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

function isValidSubmission(body){
  if(!body || typeof body!=='object') return false;
  const { answers, specs } = body;
  const keys = ['loudness','grip','balance','priority','rebound','brightness','surface'];
  if(!answers || !keys.every(k=>Number.isFinite(Number(answers[k])) && answers[k]>=1 && answers[k]<=5)) return false;
  if(!specs || typeof specs!=='object') return false;
  const must = ['length','diameter','family','mass','balanceShift','taperLen','neckDelta','tipShape','tipMaterial','tipVolume','finish','tailWeight'];
  if(!must.every(k=>k in specs)) return false;
  return true;
}

app.post('/api/submissions', (req,res)=>{
  if(!isValidSubmission(req.body)) return res.status(400).json({ ok:false, error:'Некорректные данные' });
  const id = nanoid(12);
  const created_at = new Date().toISOString();
  const user_agent = req.get('user-agent') || '';
  const answers_json = JSON.stringify(req.body.answers);
  const specs_json = JSON.stringify(req.body.specs);
  db.run(
    `INSERT INTO submissions (id, created_at, user_agent, answers_json, specs_json) VALUES (?,?,?,?,?)`,
    [id, created_at, user_agent, answers_json, specs_json],
    (err)=>{
      if(err){ console.error('DB insert error', err); return res.status(500).json({ ok:false, error:'DB error' }); }
      try{ fs.appendFileSync(BACKUP_FILE, JSON.stringify({id,created_at,user_agent,answers:JSON.parse(answers_json),specs:JSON.parse(specs_json)})+'\n'); }catch(e){}
      res.json({ ok:true, id, created_at });
    }
  );
});

app.get('/api/submissions', (req,res)=>{
  db.all(`SELECT id, created_at FROM submissions ORDER BY created_at DESC LIMIT 50`, [], (err, rows)=>{
    if(err) return res.status(500).json({ ok:false, error:'DB error' });
    res.json({ ok:true, items: rows });
  });
});

app.get('/api/submissions/:id', (req,res)=>{
  db.get(`SELECT * FROM submissions WHERE id = ?`, [req.params.id], (err,row)=>{
    if(err) return res.status(500).json({ ok:false, error:'DB error' });
    if(!row) return res.status(404).json({ ok:false, error:'Not found' });
    res.json({ ok:true, item:{
      id: row.id, created_at: row.created_at, user_agent: row.user_agent,
      answers: JSON.parse(row.answers_json), specs: JSON.parse(row.specs_json)
    }});
  });
});

app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
app.get('*', (req,res)=> res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

if (process.argv.includes('--init-db')) { console.log('База готова:', DB_FILE); process.exit(0); }
app.listen(PORT, ()=> console.log(`Server http://localhost:${PORT}`));