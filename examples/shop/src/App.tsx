import React, { useState, useEffect } from "react";

interface Product {
  id: string;
  name: string;
  price: number;
  inventory: number;
}

interface OrderResult {
  orderId: string;
  status: string;
  total: number;
}

export function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<{
    product: Product;
    quantity: number;
  } | null>(null);
  const [order, setOrder] = useState<OrderResult | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/products?q=${encodeURIComponent(search)}`)
      .then((res) => (res.ok ? res.json() : []))
      .then(setProducts)
      .catch(() => setError("Failed to load products"));
  }, [search]);

  const addToCart = (product: Product) => {
    setCart({ product, quantity: 1 });
    setError(null);
  };

  const handleCheckout = async () => {
    if (!cart) return;
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: cart.product.id,
          quantity: cart.quantity,
          paymentMethod: "fixture-token-valid",
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Checkout failed");
        return;
      }

      const confirmed = await res.json();
      setOrder(confirmed);
      setCart(null);
    } catch (err: any) {
      setError(err.message || "Network error");
    }
  };

  return (
    <div
      style={{
        maxWidth: 800,
        margin: "40px auto",
        fontFamily: "sans-serif",
        padding: 20,
      }}
    >
      <h1>Developer Gear Shop (Fixture)</h1>
      <input
        type="search"
        placeholder="Search products..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        data-testid="search-input"
        style={{ padding: "8px 12px", width: "100%", marginBottom: 20 }}
      />

      {error && (
        <div
          data-testid="error-banner"
          style={{ color: "red", marginBottom: 16 }}
        >
          {error}
        </div>
      )}

      {order ? (
        <div
          data-testid="order-confirmation"
          style={{ border: "2px solid green", padding: 20 }}
        >
          <h2>Order Confirmed!</h2>
          <p>
            Order ID: <span data-testid="order-id">{order.orderId}</span>
          </p>
          <p>
            Total: $<span data-testid="order-total">{order.total}</span>
          </p>
          <p>
            Status: <span data-testid="order-status">{order.status}</span>
          </p>
          <button onClick={() => setOrder(null)} data-testid="shop-again-btn">
            Shop Again
          </button>
        </div>
      ) : (
        <div
          style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 24 }}
        >
          <div>
            <h3>Products</h3>
            {products.map((p) => (
              <div
                key={p.id}
                style={{
                  border: "1px solid #ddd",
                  padding: 12,
                  marginBottom: 12,
                }}
                data-testid={`product-card-${p.id}`}
              >
                <h4>{p.name}</h4>
                <p>
                  Price: ${p.price} | Stock: {p.inventory}
                </p>
                <button
                  onClick={() => addToCart(p)}
                  disabled={p.inventory <= 0}
                  data-testid={`add-to-cart-${p.id}`}
                >
                  Add to Cart
                </button>
              </div>
            ))}
          </div>

          <div style={{ borderLeft: "1px solid #ddd", paddingLeft: 20 }}>
            <h3>Shopping Cart</h3>
            {cart ? (
              <div data-testid="cart-summary">
                <p>Item: {cart.product.name}</p>
                <p>Price: ${cart.product.price}</p>
                <p>Quantity: {cart.quantity}</p>
                <button
                  onClick={handleCheckout}
                  data-testid="checkout-btn"
                  style={{
                    background: "#1758B6",
                    color: "#fff",
                    padding: "10px 16px",
                    border: "none",
                  }}
                >
                  Checkout (${cart.product.price * cart.quantity})
                </button>
              </div>
            ) : (
              <p data-testid="empty-cart">Cart is empty</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
