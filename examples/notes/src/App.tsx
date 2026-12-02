import React, { useState, useEffect } from "react";

interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export function App() {
  const [notes, setNotes] = useState<Note[]>(() => {
    try {
      const saved = localStorage.getItem("fl_notes");
      return saved
        ? JSON.parse(saved)
        : [
            {
              id: "note-1",
              title: "Release Plan",
              content: "Verify acceptance tests and gate evidence.",
              createdAt: new Date().toISOString(),
            },
            {
              id: "note-2",
              title: "Architecture",
              content: "Local-first instrument with loopback controller.",
              createdAt: new Date().toISOString(),
            },
          ];
    } catch {
      return [];
    }
  });

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem("fl_notes", JSON.stringify(notes));
    } catch {}
  }, [notes]);

  const handleSaveNote = () => {
    if (!title.trim()) return;
    if (editingId) {
      setNotes((prev) =>
        prev.map((n) =>
          n.id === editingId
            ? { ...n, title: title.trim(), content: content.trim() }
            : n,
        ),
      );
      setEditingId(null);
    } else {
      const newNote: Note = {
        id: `note-${Date.now()}`,
        title: title.trim(),
        content: content.trim(),
        createdAt: new Date().toISOString(),
      };
      setNotes((prev) => [newNote, ...prev]);
    }
    setTitle("");
    setContent("");
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const handleClearAll = () => {
    setNotes([]);
    localStorage.removeItem("fl_notes");
  };

  const filtered = notes.filter(
    (n) =>
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      n.content.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div
      style={{
        maxWidth: 700,
        margin: "40px auto",
        fontFamily: "sans-serif",
        padding: 20,
      }}
    >
      <h1>Developer Notes (Local Storage Fixture)</h1>
      <input
        type="search"
        placeholder="Search notes..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        data-testid="notes-search-input"
        style={{ padding: "8px 12px", width: "100%", marginBottom: 20 }}
      />

      <div
        style={{
          border: "1px solid #ccc",
          padding: 16,
          marginBottom: 24,
          borderRadius: 4,
        }}
      >
        <h3>{editingId ? "Edit Note" : "Create New Note"}</h3>
        <input
          type="text"
          placeholder="Note Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          data-testid="note-title-input"
          style={{ width: "100%", padding: 8, marginBottom: 8 }}
        />
        <textarea
          placeholder="Note Content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          data-testid="note-content-input"
          rows={3}
          style={{ width: "100%", padding: 8, marginBottom: 8 }}
        />
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={handleSaveNote}
            data-testid="save-note-btn"
            style={{ padding: "8px 16px" }}
          >
            {editingId ? "Update Note" : "Add Note"}
          </button>
          {editingId && (
            <button
              onClick={() => {
                setEditingId(null);
                setTitle("");
                setContent("");
              }}
            >
              Cancel
            </button>
          )}
          <button
            onClick={handleClearAll}
            data-testid="clear-all-notes-btn"
            style={{ marginLeft: "auto", color: "red" }}
          >
            Reset All
          </button>
        </div>
      </div>

      <div data-testid="notes-list">
        <h3>Existing Notes ({filtered.length})</h3>
        {filtered.length === 0 ? (
          <p data-testid="empty-notes-message">No notes found.</p>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              data-testid={`note-card-${n.id}`}
              style={{
                border: "1px solid #e0e0e0",
                padding: 12,
                marginBottom: 12,
                borderRadius: 4,
              }}
            >
              <h4 style={{ margin: "0 0 6px 0" }}>{n.title}</h4>
              <p style={{ margin: "0 0 8px 0", color: "#444" }}>{n.content}</p>
              <div style={{ display: "flex", gap: 8, fontSize: 12 }}>
                <button
                  onClick={() => {
                    setEditingId(n.id);
                    setTitle(n.title);
                    setContent(n.content);
                  }}
                  data-testid={`edit-note-${n.id}`}
                >
                  Edit
                </button>
                <button
                  onClick={() => handleDeleteNote(n.id)}
                  data-testid={`delete-note-${n.id}`}
                  style={{ color: "red" }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
export default App;
