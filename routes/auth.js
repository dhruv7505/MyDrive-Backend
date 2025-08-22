import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { authMiddleware } from "../middleware/authMiddleware.js";

dotenv.config();



const router = express.Router();
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

// 🔑 Helper to generate JWT
const generateToken = (userId) => {
    return jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: "1d" });
};

// ✅ Signup
router.post("/signup", async (req, res) => {
    try {
        const { email, password, name } = req.body;

        // check if user exists
        const { data: existingUser } = await supabase
            .from("users")
            .select("*")
            .eq("email", email)
            .single();

        if (existingUser) {
            return res.status(400).json({ message: "User already exists" });
        }

        // hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        // insert new user
        const { data, error } = await supabase
            .from("users")
            .insert([{ email, password: hashedPassword, name }])
            .select()
            .single();

        if (error) throw error;

        const token = generateToken(data.id);
        res.status(201).json({
            message: "Signup successful",
            token, // send back JWT
            user: {
                id: data.id,
                email: data.email,
                name: data.name
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ✅ Login
router.post("/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        const { data: user, error } = await supabase
            .from("users")
            .select("*")
            .eq("email", email)
            .single();

        if (error || !user) {
            return res.status(400).json({ message: "Invalid credentials" });
        }

        const validPass = await bcrypt.compare(password, user.password);
        if (!validPass) {
            return res.status(400).json({ message: "Invalid credentials" });
        }

        const token = generateToken(user.id);
        res.json({
            message: "Login successful",
            token, // send back JWT
            user: {
                id: user.id,
                email: user.email,
                name: user.name
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.post("/logout", authMiddleware, async (req, res) => {
    const token = req.token; // extract from middleware
    const decoded = jwt.decode(token);

    await supabase
        .from("blacklisted_tokens")
        .insert([{ token, expiry: new Date(decoded.exp * 1000) }]);

    res.json({ message: "Logout successful" });
});


export default router;
