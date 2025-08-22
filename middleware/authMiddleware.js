import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config();

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);

export const authMiddleware = async (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Not authorized, no token" });
    }

    const token = authHeader.split(" ")[1];

    try {
        // ✅ check blacklist
        const { data: blacklisted } = await supabase
            .from("blacklisted_tokens")
            .select("*")
            .eq("token", token)
            .maybeSingle();

        if (blacklisted) {
            return res.status(401).json({ message: "Token expired. Please login again." });
        }

        // ✅ verify token
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded; // { id: ... }
        req.token = token;  // useful for logout
        next();
    } catch (err) {
        res.status(401).json({ message: "Token invalid" });
    }
};
