import express from "express";
import supabase from "../config/supabase.js";
import { authMiddleware } from "../middleware/authMiddleware.js";

const router = express.Router();

// POST /api/folders  { name, parentId? }
router.post("/", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const { name, parentId } = req.body;
        if (!name) return res.status(400).json({ message: "name required" });

        const { data, error } = await supabase
            .from("folders")
            .insert([{ name, parent_id: parentId || null, owner_id: userId }])
            .select()
            .single();

        if (error) return res.status(500).json({ message: error.message });
        res.json({ message: "Folder created", folder: data });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

router.post("/create", authMiddleware, async (req, res) => {
    try {
        const { name, parentId } = req.body;
        const userId = req.user.id;

        const { data, error } = await supabase
            .from("folders")
            .insert([{ name, parent_id: parentId, owner_id: userId }])
            .select()
            .single();

        if (error) throw error;

        res.json(data);
    } catch (err) {
        console.error("Folder creation failed:", err.message);
        res.status(400).json({ error: err.message });
    }
});
// PATCH /api/folders/:id  { newName }
router.patch("/:id", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const folderId = req.params.id;
        const { newName } = req.body;
        if (!newName) return res.status(400).json({ message: "newName required" });

        const { data, error } = await supabase
            .from("folders")
            .update({ name: newName, updated_at: new Date().toISOString() })
            .eq("id", folderId)
            .eq("owner_id", userId)
            .select()
            .single();

        if (error) return res.status(500).json({ message: error.message });
        if (!data) return res.status(404).json({ message: "Folder not found" });

        res.json({ message: "Folder renamed", folder: data });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});
router.get("/list", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const { data: folders, error } = await supabase
            .from("folders")
            .select("*")
            .eq("owner_id", userId)
            .is("deleted_at", null) // only active folders
            .order("created_at", { ascending: true });

        if (error) return res.status(500).json({ message: error.message });
        res.json(folders || []);
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

export default router;
