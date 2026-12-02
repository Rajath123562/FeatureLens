import express from "express";

const app = express();
app.use(express.json());

interface Member {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member" | "guest";
}

let members: Member[] = [
  {
    id: "usr-1",
    name: "Alice Architect",
    email: "alice@example.local",
    role: "admin",
  },
  {
    id: "usr-2",
    name: "Bob Builder",
    email: "bob@example.local",
    role: "member",
  },
  {
    id: "usr-3",
    name: "Charlie Client",
    email: "charlie@example.local",
    role: "guest",
  },
];

app.get("/api/members", (req, res) => {
  res.json(members);
});

app.post("/api/members", (req, res) => {
  const actorRole = req.headers["x-role"] as string;
  if (actorRole !== "admin") {
    return res.status(403).json({ error: "Only admins can add team members" });
  }

  const { name, email, role } = req.body;
  if (!name || !email || !["admin", "member", "guest"].includes(role)) {
    return res.status(400).json({ error: "Invalid member data" });
  }

  const newMember: Member = { id: `usr-${Date.now()}`, name, email, role };
  members.push(newMember);
  res.status(201).json(newMember);
});

app.delete("/api/members/:id", (req, res) => {
  const actorRole = req.headers["x-role"] as string;
  if (actorRole !== "admin") {
    return res
      .status(403)
      .json({ error: "Only admins can remove team members" });
  }

  members = members.filter((m) => m.id !== req.params.id);
  res.status(200).json({ success: true });
});

export { app };

if (process.env.NODE_ENV !== "test") {
  app.listen(3002, "127.0.0.1", () => {
    console.log("Teams backend running on http://127.0.0.1:3002");
  });
}
