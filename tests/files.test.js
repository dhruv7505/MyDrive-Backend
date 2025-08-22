// ✅ mock BEFORE importing app.js
const testUserId = "11111111-1111-1111-1111-111111111111";

jest.mock("../middleware/authMiddleware.js", () => ({
    authMiddleware: (req, res, next) => {
        req.user = { id: testUserId }; // ✅ fake user with UUID
        next();
    },
}));

import request from "supertest";
import app from "../app.js"; // import after the mock

describe("Files API", () => {
    let token;

    beforeAll(() => {
        token = "fake-token"; // doesn’t matter now
    });

    it("should upload a file", async () => {
        const res = await request(app)
            .post("/api/files/upload")
            .set("Authorization", `Bearer ${token}`)
            .attach("file", "tests/sample.txt");

        console.log("Upload response:", res.body);

        expect(res.statusCode).toBe(200);
        expect(res.body).toHaveProperty("file");
        expect(res.body.file).toHaveProperty("id");
        expect(res.body.file).toHaveProperty("name", "sample.txt");
    });

    it("should list files", async () => {
        const res = await request(app)
            .get("/api/files/list")
            .set("Authorization", `Bearer ${token}`);

        console.log("List response:", res.body);

        expect(res.statusCode).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);

        if (res.body.length > 0) {
            expect(res.body[0]).toHaveProperty("id");
            expect(res.body[0]).toHaveProperty("name");
        }
    });
});
