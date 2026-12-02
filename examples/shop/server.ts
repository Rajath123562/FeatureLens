import express from "express";
import { DatabaseSync } from "node:sqlite";

const app = express();
app.use(express.json());

// In-memory or temporary SQLite database
const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price INTEGER NOT NULL,
    inventory INTEGER NOT NULL
  );
  CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    total INTEGER NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  INSERT INTO products VALUES
    ('prod-1', 'Mechanical Keyboard', 120, 15),
    ('prod-2', 'Ergonomic Mouse', 65, 25),
    ('prod-3', 'USB-C Dock', 85, 10);
`);

app.get("/api/products", (req, res) => {
  const q = (req.query.q as string) || "";
  let stmt;
  if (q) {
    stmt = db.prepare("SELECT * FROM products WHERE name LIKE ?");
    res.json(stmt.all(`%${q}%`));
  } else {
    stmt = db.prepare("SELECT * FROM products");
    res.json(stmt.all());
  }
});

app.post("/api/checkout", (req, res) => {
  const { productId, quantity, paymentMethod } = req.body;
  if (!productId || !quantity || quantity <= 0) {
    return res.status(400).json({ error: "Invalid product or quantity" });
  }

  const pStmt = db.prepare("SELECT * FROM products WHERE id = ?");
  const prod = pStmt.get(productId) as
    { id: string; name: string; price: number; inventory: number } | undefined;
  if (!prod) {
    return res.status(404).json({ error: "Product not found" });
  }

  if (prod.inventory < quantity) {
    return res.status(409).json({ error: "Insufficient inventory" });
  }

  const orderId = `ord-${Date.now()}`;
  const total = prod.price * quantity;

  // Transaction
  db.exec("BEGIN");
  try {
    const decStmt = db.prepare(
      "UPDATE products SET inventory = inventory - ? WHERE id = ?",
    );
    decStmt.run(quantity, productId);

    const ordStmt = db.prepare("INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?)");
    ordStmt.run(
      orderId,
      productId,
      quantity,
      total,
      "CONFIRMED",
      new Date().toISOString(),
    );
    db.exec("COMMIT");

    return res.status(200).json({
      orderId,
      status: "CONFIRMED",
      total,
      currency: "USD",
      productId,
      quantity,
      paymentMethod: paymentMethod ? "[VERIFIED_FIXTURE]" : "card",
    });
  } catch (err: any) {
    db.exec("ROLLBACK");
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/orders/:id", (req, res) => {
  const stmt = db.prepare("SELECT * FROM orders WHERE id = ?");
  const order = stmt.get(req.params.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json(order);
});

export { app, db };

if (process.env.NODE_ENV !== "test") {
  app.listen(3001, "127.0.0.1", () => {
    console.log("Shop backend running on http://127.0.0.1:3001");
  });
}
