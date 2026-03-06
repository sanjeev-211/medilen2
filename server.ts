import express from "express";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
dotenv.config();

// POST /api/genai
const genai = new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY });

app.post("/api/genai", async (req, res) => {
  try {
    const { prompt } = req.body;
    const response = await genai.generateText({ prompt });
    res.json(response);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "GenAI request failed" });
  }
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize SQLite database
const db = new Database("medilens.db");

// Create tables if not exist
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    password TEXT,
    name TEXT
  );

  CREATE TABLE IF NOT EXISTS history (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    type TEXT,
    date TEXT,
    summary TEXT,
    interpretation TEXT,
    riskScore INTEGER,
    suggestedSpecialization TEXT,
    data TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS profile (
    user_id TEXT PRIMARY KEY,
    name TEXT,
    age TEXT,
    gender TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 5000; // use 5000 to avoid conflicts

  app.use(express.json());
  app.use(cors()); // allow frontend requests

  // -------- Auth Routes --------
  app.post("/api/register", (req, res) => {
    const { email, password, name } = req.body;
    const id = Date.now().toString();

    try {
      const insert = db.prepare("INSERT INTO users (id, email, password, name) VALUES (?, ?, ?, ?)");
      insert.run(id, email, password, name);
      res.status(201).json({ id, email, name });
    } catch (err: any) {
      if (err.message.includes("UNIQUE constraint failed")) {
        res.status(400).json({ error: "Email already exists" });
      } else {
        res.status(500).json({ error: "Registration failed" });
      }
    }
  });

  app.post("/api/login", (req, res) => {
    const { email, password } = req.body;
    try {
      const user = db.prepare("SELECT * FROM users WHERE email = ? AND password = ?").get(email, password) as any;
      if (user) {
        res.json({ id: user.id, email: user.email, name: user.name });
      } else {
        res.status(401).json({ error: "Invalid credentials" });
      }
    } catch (err) {
      res.status(500).json({ error: "Login failed" });
    }
  });

  // -------- History Routes --------
  app.get("/api/history", (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).json({ error: "User ID required" });

    try {
      const rows = db.prepare("SELECT * FROM history WHERE user_id = ? ORDER BY date DESC").all(userId);
      const history = rows.map((row: any) => ({
        ...row,
        prescriptionData: row.type === 'prescription' ? JSON.parse(row.data) : undefined,
        labData: row.type === 'lab-report' ? JSON.parse(row.data) : undefined,
      }));
      res.json(history);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch history" });
    }
  });

  app.post("/api/history", (req, res) => {
    const { id, userId, type, date, summary, interpretation, riskScore, suggestedSpecialization, prescriptionData, labData } = req.body;
    const data = JSON.stringify(type === 'prescription' ? prescriptionData : labData);

    try {
      const insert = db.prepare(`
        INSERT INTO history (id, user_id, type, date, summary, interpretation, riskScore, suggestedSpecialization, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      insert.run(id, userId, type, date, summary, interpretation, riskScore, suggestedSpecialization, data);
      res.status(201).json({ success: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Failed to save history" });
    }
  });

  app.delete("/api/history/:id", (req, res) => {
    try {
      db.prepare("DELETE FROM history WHERE id = ?").run(req.params.id);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to delete history" });
    }
  });

  // -------- Profile Routes --------
  app.get("/api/profile", (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).json({ error: "User ID required" });

    try {
      const profile = db.prepare("SELECT * FROM profile WHERE user_id = ?").get(userId);
      res.json(profile || null);
    } catch (err) {
      res.status(500).json({ error: "Failed to fetch profile" });
    }
  });

  app.post("/api/profile", (req, res) => {
    const { userId, name, age, gender } = req.body;
    try {
      db.prepare(`
        INSERT OR REPLACE INTO profile (user_id, name, age, gender)
        VALUES (?, ?, ?, ?)
      `).run(userId, name, age, gender);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Failed to save profile" });
    }
  });

  // -------- Vite middleware for development --------
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  // Start backend server
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

// Start everything
startServer();