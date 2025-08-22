// app.js
import express from "express";
import cors from "cors";
import dotenv from "dotenv";

import authRoutes from "./routes/auth.js";
import filesRoutes from "./routes/files.js";
import foldersRoutes from "./routes/folders.js";
import sharingRoutes from "./routes/shares.js";
import publicRoutes from "./routes/public.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/files", filesRoutes);
app.use("/api/folders", foldersRoutes);
app.use("/api/shares", sharingRoutes);
app.use("/public", publicRoutes);

app.get("/", (req, res) => {
    res.send("Backend is running");
});

export default app;
