"""
Buvaki Desktop Native App (Python)
==================================
A native desktop video player and browser for Buvaki Longs.
Built with standard library Tkinter - runs immediately on Windows, macOS, and Linux!

To run:
    python3 desktop_app.py

Requirements:
    pip install requests
"""

import sys
import os
import json
import threading
import webbrowser
from typing import Optional, List, Dict

try:
    import tkinter as tk
    from tkinter import ttk, messagebox, filedialog, simpledialog
except ImportError:
    print("Error: Tkinter is required to run the desktop application.")
    sys.exit(1)

# Import the Buvaki client
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from buvaki_client import BuvakiClient, BuvakiAPIError

SERVER_URL = os.environ.get("BUVAKI_SERVER_URL", "http://localhost:3000")

class BuvakiDesktopApp:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.root.title("Buvaki - Longs Desktop Native Player")
        self.root.geometry("1100x740")
        self.root.minsize(850, 550)

        # Dark theme colors matching Buvaki
        self.bg_color = "#0f0f0f"
        self.card_bg = "#1f1f1f"
        self.card_border = "#2f2f2f"
        self.accent_color = "#8b5cf6" # Violet
        self.text_color = "#f1f1f1"
        self.muted_text = "#aaaaaa"
        self.root.configure(bg=self.bg_color)

        self.client = BuvakiClient(SERVER_URL)
        self.current_user = None
        self.longs_list: List[Dict] = []
        self.current_channel = "all"

        self.setup_styles()
        self.build_ui()

        # Auto-login as guest on launch in background thread
        threading.Thread(target=self.initialize_app, daemon=True).start()

    def setup_styles(self):
        style = ttk.Style()
        style.theme_use("clam")
        style.configure("TFrame", background=self.bg_color)
        style.configure("Card.TFrame", background=self.card_bg)
        style.configure("TLabel", background=self.bg_color, foreground=self.text_color, font=("Helvetica", 10))
        style.configure("Title.TLabel", font=("Helvetica", 12, "bold"))
        style.configure("Header.TLabel", font=("Helvetica", 14, "bold"))
        style.configure("Muted.TLabel", foreground=self.muted_text, font=("Helvetica", 9))
        style.configure("Accent.TButton", background=self.accent_color, foreground="white", font=("Helvetica", 9, "bold"))

    def build_ui(self):
        # 1. TOP HEADER / APP BAR
        self.header_frame = tk.Frame(self.root, bg="#181818", height=56, padx=16, pady=10)
        self.header_frame.pack(fill=tk.X, side=tk.TOP)

        # Brand Logo / Title
        brand_label = tk.Label(
            self.header_frame,
            text="BUVAKI  LONGS",
            bg="#181818",
            fg="white",
            font=("Helvetica", 14, "bold"),
            cursor="hand2"
        )
        brand_label.pack(side=tk.LEFT, padx=(0, 20))
        brand_label.bind("<Button-1>", lambda e: self.load_longs())

        # Search Bar
        self.search_var = tk.StringVar()
        self.search_entry = tk.Entry(
            self.header_frame,
            textvariable=self.search_var,
            bg="#2a2a2a",
            fg="white",
            insertbackground="white",
            relief=tk.FLAT,
            font=("Helvetica", 11),
            width=36
        )
        self.search_entry.pack(side=tk.LEFT, ipady=6, padx=5)
        self.search_entry.bind("<Return>", lambda e: self.on_search())

        search_btn = tk.Button(
            self.header_frame,
            text="Search",
            command=self.on_search,
            bg="#383838",
            fg="white",
            activebackground="#4a4a4a",
            activeforeground="white",
            relief=tk.FLAT,
            font=("Helvetica", 9, "bold"),
            padx=12,
            pady=4
        )
        search_btn.pack(side=tk.LEFT, padx=(0, 10))

        # Upload Video Button
        upload_btn = tk.Button(
            self.header_frame,
            text="+ Upload Video",
            command=self.open_upload_dialog,
            bg=self.accent_color,
            fg="white",
            activebackground="#7c3aed",
            activeforeground="white",
            relief=tk.FLAT,
            font=("Helvetica", 9, "bold"),
            padx=12,
            pady=4
        )
        upload_btn.pack(side=tk.RIGHT, padx=5)

        # User Status Pill
        self.user_btn = tk.Button(
            self.header_frame,
            text="Connecting...",
            command=self.show_auth_dialog,
            bg="#2a2a2a",
            fg="#e0e0e0",
            relief=tk.FLAT,
            font=("Helvetica", 9),
            padx=10,
            pady=4
        )
        self.user_btn.pack(side=tk.RIGHT, padx=5)

        # 2. CHANNEL FILTER BAR
        self.channels_frame = tk.Frame(self.root, bg=self.bg_color, pady=8, padx=16)
        self.channels_frame.pack(fill=tk.X, side=tk.TOP)

        self.channels = ["All", "Tech", "Cyberpunk", "Gaming", "Photography", "Design"]
        for ch in self.channels:
            btn = tk.Button(
                self.channels_frame,
                text=ch,
                command=lambda c=ch: self.filter_by_channel(c),
                bg="#272727",
                fg="white",
                activebackground=self.accent_color,
                activeforeground="white",
                relief=tk.FLAT,
                font=("Helvetica", 9),
                padx=10,
                pady=2
            )
            btn.pack(side=tk.LEFT, padx=3)

        # 3. MAIN CONTENT: SCROLLABLE VIDEO GRID
        main_container = tk.Frame(self.root, bg=self.bg_color)
        main_container.pack(fill=tk.BOTH, expand=True, padx=16, pady=8)

        # Canvas with scrollbar for cards
        self.canvas = tk.Canvas(main_container, bg=self.bg_color, highlightthickness=0)
        self.scrollbar = tk.Scrollbar(main_container, orient=tk.VERTICAL, command=self.canvas.yview)
        self.scrollable_frame = tk.Frame(self.canvas, bg=self.bg_color)

        self.scrollable_frame.bind(
            "<Configure>",
            lambda e: self.canvas.configure(scrollregion=self.canvas.bbox("all"))
        )
        self.canvas.create_window((0, 0), window=self.scrollable_frame, anchor="nw")
        self.canvas.configure(xscrollcommand=self.scrollbar.set, yscrollcommand=self.scrollbar.set)

        self.canvas.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        self.scrollbar.pack(side=tk.RIGHT, fill=tk.Y)

        # Mousewheel scroll support
        self.canvas.bind_all("<MouseWheel>", self._on_mousewheel)

        # 4. STATUS FOOTER
        self.footer = tk.Frame(self.root, bg="#121212", height=28, padx=16)
        self.footer.pack(fill=tk.X, side=tk.BOTTOM)
        self.status_label = tk.Label(self.footer, text="Ready", bg="#121212", fg="#888888", font=("Helvetica", 9))
        self.status_label.pack(side=tk.LEFT, pady=4)

        server_link = tk.Label(
            self.footer,
            text=f"Server: {SERVER_URL} (Open Docs)",
            bg="#121212",
            fg=self.accent_color,
            cursor="hand2",
            font=("Helvetica", 9, "underline")
        )
        server_link.pack(side=tk.RIGHT, pady=4)
        server_link.bind("<Button-1>", lambda e: webbrowser.open(f"{SERVER_URL}/api/docs"))

    def _on_mousewheel(self, event):
        self.canvas.yview_scroll(int(-1 * (event.delta / 120)), "units")

    def initialize_app(self):
        try:
            self.set_status("Connecting to Buvaki server...")
            health = self.client.health()
            guest = self.client.guest_login()
            self.current_user = guest.get("user")
            user_text = f"👤 {self.current_user.get('username', 'Guest')}"
            self.root.after(0, lambda: self.user_btn.config(text=user_text))
            self.load_longs()
        except Exception as e:
            self.set_status(f"Error: {e}")
            self.root.after(0, lambda: self.user_btn.config(text="⚠️ Offline"))

    def set_status(self, text: str):
        self.root.after(0, lambda: self.status_label.config(text=text))

    def filter_by_channel(self, channel: str):
        self.current_channel = channel.lower()
        self.load_longs()

    def on_search(self):
        query = self.search_var.get().strip()
        self.load_longs(search=query if query else None)

    def load_longs(self, search: Optional[str] = None):
        self.set_status("Loading Longs...")
        def _fetch():
            try:
                ch = None if self.current_channel == "all" else self.current_channel
                res = self.client.get_longs(sort="hot", channel=ch, search=search, limit=40)
                items = res.get("items", [])
                self.root.after(0, lambda: self.render_video_cards(items))
                self.set_status(f"Loaded {len(items)} Longs (Channel: {self.current_channel.capitalize()})")
            except Exception as e:
                self.set_status(f"Failed to load Longs: {e}")
        threading.Thread(target=_fetch, daemon=True).start()

    def render_video_cards(self, items: List[Dict]):
        # Clear existing cards
        for widget in self.scrollable_frame.winfo_children():
            widget.destroy()

        if not items:
            empty_lbl = tk.Label(
                self.scrollable_frame,
                text="No videos found. Click '+ Upload Video' to add the first one!",
                bg=self.bg_color,
                fg=self.muted_text,
                font=("Helvetica", 12),
                pady=40
            )
            empty_lbl.pack(fill=tk.BOTH, expand=True)
            return

        row_frame = None
        for idx, item in enumerate(items):
            if idx % 3 == 0:
                row_frame = tk.Frame(self.scrollable_frame, bg=self.bg_color)
                row_frame.pack(fill=tk.X, pady=8)

            card = self.create_video_card(row_frame, item)
            card.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=8)

    def create_video_card(self, parent: tk.Widget, item: Dict) -> tk.Widget:
        card = tk.Frame(parent, bg=self.card_bg, relief=tk.FLAT, bd=0, padx=10, pady=10)

        # Video Thumbnail Banner / Placeholder
        thumb_bg = "#262626"
        thumb_frame = tk.Frame(card, bg=thumb_bg, height=140, cursor="hand2")
        thumb_frame.pack(fill=tk.X)
        thumb_frame.pack_propagate(False)

        # Play Icon Overlay
        play_btn = tk.Label(
            thumb_frame,
            text="▶ PLAY STREAM",
            bg=self.accent_color,
            fg="white",
            font=("Helvetica", 10, "bold"),
            padx=10,
            pady=4,
            cursor="hand2"
        )
        play_btn.place(relx=0.5, rely=0.5, anchor=tk.CENTER)

        # Duration badge
        duration_sec = item.get("duration", 120)
        mins = duration_sec // 60
        secs = duration_sec % 60
        dur_lbl = tk.Label(
            thumb_frame,
            text=f"{mins}:{secs:02d}",
            bg="#000000",
            fg="white",
            font=("Helvetica", 8, "bold"),
            padx=4,
            pady=1
        )
        dur_lbl.place(relx=0.96, rely=0.92, anchor=tk.SE)

        # Video details
        title_text = item.get("title", "Untitled Long")
        if len(title_text) > 45:
            title_text = title_text[:42] + "..."

        title_lbl = tk.Label(
            card,
            text=title_text,
            bg=self.card_bg,
            fg="white",
            font=("Helvetica", 10, "bold"),
            wraplength=280,
            justify=tk.LEFT,
            anchor="w",
            cursor="hand2"
        )
        title_lbl.pack(fill=tk.X, pady=(8, 2))

        author = item.get("author", {}).get("username") or "Creator"
        sub = item.get("subBuvakiName") or "tech"
        score = item.get("score", 1)
        comments = item.get("commentCount", 0)

        meta_lbl = tk.Label(
            card,
            text=f"b/{sub} • by {author}\\n👍 {score}  💬 {comments} comments",
            bg=self.card_bg,
            fg=self.muted_text,
            font=("Helvetica", 8),
            justify=tk.LEFT,
            anchor="w"
        )
        meta_lbl.pack(fill=tk.X)

        # Actions Row
        actions = tk.Frame(card, bg=self.card_bg, pady=6)
        actions.pack(fill=tk.X)

        def _play():
            self.play_video(item)

        play_act = tk.Button(
            actions,
            text="Watch Video",
            command=_play,
            bg="#2a2a2a",
            fg="white",
            activebackground=self.accent_color,
            relief=tk.FLAT,
            font=("Helvetica", 8, "bold"),
            padx=8,
            pady=2
        )
        play_act.pack(side=tk.LEFT)

        def _vote():
            self.vote_video(item)

        vote_act = tk.Button(
            actions,
            text="▲ Like",
            command=_vote,
            bg="#222222",
            fg="#a0a0a0",
            activeforeground="white",
            relief=tk.FLAT,
            font=("Helvetica", 8),
            padx=6,
            pady=2
        )
        vote_act.pack(side=tk.RIGHT)

        # Bind clicks to play
        thumb_frame.bind("<Button-1>", lambda e: _play())
        play_btn.bind("<Button-1>", lambda e: _play())
        title_lbl.bind("<Button-1>", lambda e: _play())

        return card

    def play_video(self, item: Dict):
        """Streams the video using system media player or browser with HTTP 206."""
        raw_url = item.get("videoUrl") or item.get("streamUrl")
        if not raw_url:
            messagebox.showwarning("Notice", "No stream URL found for this video.")
            return

        stream_url = self.client.get_stream_url(raw_url)
        self.set_status(f"Streaming: {stream_url}")
        
        try:
            webbrowser.open(stream_url)
        except Exception as e:
            messagebox.showerror("Error", f"Failed to open video stream: {e}")

    def vote_video(self, item: Dict):
        def _vote():
            try:
                res = self.client.vote_post(item["id"], "up")
                self.set_status(f"Liked {item.get('title')}")
                self.load_longs()
            except Exception as e:
                self.set_status(f"Vote error: {e}")
        threading.Thread(target=_vote, daemon=True).start()

    def open_upload_dialog(self):
        """File picker for uploading native desktop media directly."""
        file_path = filedialog.askopenfilename(
            title="Select Video for Buvaki Longs",
            filetypes=[("Video Files", "*.mp4 *.webm *.mov *.mkv *.avi"), ("All Files", "*.*")]
        )
        if not file_path:
            return

        dlg = tk.Toplevel(self.root)
        dlg.title("Publish Long Video")
        dlg.geometry("450x380")
        dlg.configure(bg=self.card_bg)
        dlg.transient(self.root)
        dlg.grab_set()

        tk.Label(dlg, text="Title", bg=self.card_bg, fg="white", font=("Helvetica", 10, "bold")).pack(anchor="w", padx=16, pady=(12, 2))
        title_ent = tk.Entry(dlg, bg="#2a2a2a", fg="white", insertbackground="white", relief=tk.FLAT, font=("Helvetica", 10))
        title_ent.pack(fill=tk.X, padx=16, ipady=4)
        title_ent.insert(0, os.path.splitext(os.path.basename(file_path))[0])

        tk.Label(dlg, text="Description", bg=self.card_bg, fg="white", font=("Helvetica", 10, "bold")).pack(anchor="w", padx=16, pady=(8, 2))
        desc_text = tk.Text(dlg, bg="#2a2a2a", fg="white", insertbackground="white", relief=tk.FLAT, height=4, font=("Helvetica", 10))
        desc_text.pack(fill=tk.X, padx=16)

        tk.Label(dlg, text="Channel", bg=self.card_bg, fg="white", font=("Helvetica", 10, "bold")).pack(anchor="w", padx=16, pady=(8, 2))
        ch_var = tk.StringVar(value="tech")
        ch_menu = ttk.Combobox(dlg, textvariable=ch_var, values=["tech", "cyberpunk", "gaming", "photography", "design"])
        ch_menu.pack(fill=tk.X, padx=16)

        progress_lbl = tk.Label(dlg, text="", bg=self.card_bg, fg=self.accent_color, font=("Helvetica", 9))
        progress_lbl.pack(pady=8)

        def _do_upload():
            title = title_ent.get().strip()
            if not title:
                messagebox.showwarning("Validation", "Please enter a title")
                return

            desc = desc_text.get("1.0", tk.END).strip()
            ch = ch_var.get()
            progress_lbl.config(text="Uploading video to server media vault...")

            def _worker():
                try:
                    upload_res = self.client.upload_media(file_path, media_type="long")
                    video_url = upload_res.get("url")
                    media_id = upload_res.get("mediaId")
                    
                    self.client.create_long(
                        title=title,
                        content=desc,
                        video_url=video_url,
                        channel_name=ch,
                        media_id=media_id
                    )
                    dlg.destroy()
                    messagebox.showinfo("Success", "Your video has been published to Buvaki Longs!")
                    self.load_longs()
                except Exception as e:
                    progress_lbl.config(text=f"Upload failed: {e}")

            threading.Thread(target=_worker, daemon=True).start()

        tk.Button(
            dlg,
            text="Upload & Publish Long",
            command=_do_upload,
            bg=self.accent_color,
            fg="white",
            relief=tk.FLAT,
            font=("Helvetica", 10, "bold"),
            pady=6
        ).pack(fill=tk.X, padx=16, pady=12)

    def show_auth_dialog(self):
        """Switch between guest or registered account."""
        email = simpledialog.askstring("Account Login", "Enter your username or email:", parent=self.root)
        if email:
            self.client.guest_login(username=email)
            self.user_btn.config(text=f"👤 {email}")
            self.load_longs()

if __name__ == "__main__":
    root = tk.Tk()
    app = BuvakiDesktopApp(root)
    root.mainloop()
