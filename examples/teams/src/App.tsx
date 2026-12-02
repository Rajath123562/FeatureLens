import React, { useState, useEffect } from "react";

interface Member {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member" | "guest";
}

export function App() {
  const [role, setRole] = useState<"admin" | "member" | "guest">("admin");
  const [members, setMembers] = useState<Member[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [memberRole, setMemberRole] = useState<"admin" | "member" | "guest">(
    "member",
  );
  const [error, setError] = useState<string | null>(null);

  const fetchMembers = () => {
    fetch("/api/members")
      .then((res) => (res.ok ? res.json() : []))
      .then(setMembers)
      .catch(() => setError("Failed to fetch members"));
  };

  useEffect(() => {
    fetchMembers();
  }, []);

  const handleAddMember = async () => {
    setError(null);
    try {
      const res = await fetch("/api/members", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-role": role,
        },
        body: JSON.stringify({ name, email, role: memberRole }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Action forbidden");
        return;
      }

      setName("");
      setEmail("");
      fetchMembers();
    } catch (err: any) {
      setError(err.message || "Network error");
    }
  };

  const handleRemoveMember = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/members/${id}`, {
        method: "DELETE",
        headers: { "x-role": role },
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Action forbidden");
        return;
      }

      fetchMembers();
    } catch (err: any) {
      setError(err.message || "Network error");
    }
  };

  return (
    <div
      style={{
        maxWidth: 750,
        margin: "40px auto",
        fontFamily: "sans-serif",
        padding: 20,
      }}
    >
      <h1>Team Roles & Membership (Fixture)</h1>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 20,
        }}
      >
        <span>Active User Role:</span>
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as any)}
          data-testid="active-role-select"
          style={{ padding: "4px 8px" }}
        >
          <option value="admin">Admin (Full Access)</option>
          <option value="member">Member (Read Only)</option>
          <option value="guest">Guest (Restricted)</option>
        </select>
      </div>

      {error && (
        <div
          data-testid="error-banner"
          style={{ color: "red", marginBottom: 16 }}
        >
          {error}
        </div>
      )}

      {role === "admin" && (
        <div
          style={{
            border: "1px solid #ccc",
            padding: 16,
            marginBottom: 20,
            borderRadius: 4,
          }}
        >
          <h3>Add Member</h3>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              placeholder="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-testid="member-name-input"
            />
            <input
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              data-testid="member-email-input"
            />
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value as any)}
              data-testid="member-role-select"
            >
              <option value="admin">Admin</option>
              <option value="member">Member</option>
              <option value="guest">Guest</option>
            </select>
            <button onClick={handleAddMember} data-testid="add-member-btn">
              Add
            </button>
          </div>
        </div>
      )}

      <div data-testid="members-table">
        <h3>Team Members ({members.length})</h3>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #ddd", textAlign: "left" }}>
              <th style={{ padding: 8 }}>Name</th>
              <th style={{ padding: 8 }}>Email</th>
              <th style={{ padding: 8 }}>Role</th>
              <th style={{ padding: 8 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr
                key={m.id}
                style={{ borderBottom: "1px solid #eee" }}
                data-testid={`member-row-${m.id}`}
              >
                <td style={{ padding: 8 }}>{m.name}</td>
                <td style={{ padding: 8 }}>{m.email}</td>
                <td style={{ padding: 8 }}>{m.role}</td>
                <td style={{ padding: 8 }}>
                  {role === "admin" ? (
                    <button
                      onClick={() => handleRemoveMember(m.id)}
                      data-testid={`remove-member-${m.id}`}
                      style={{ color: "red" }}
                    >
                      Remove
                    </button>
                  ) : (
                    <span style={{ color: "#888", fontSize: 12 }}>
                      Forbidden
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
export default App;
