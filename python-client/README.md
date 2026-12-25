# Buvaki Python Desktop Native App & SDK Guide

This guide explains how to connect to Buvaki's REST API and build native desktop applications using Python.

---

## 1. Quick Start

### Install Dependencies
```bash
pip install requests
```

*(Optional for advanced image/GUI rendering)*:
```bash
pip install pillow
```

### Run the Included Native Desktop Player
```bash
python3 desktop_app.py
```
The desktop app will launch a native dark-mode player window that connects to the Buvaki server, displays the Longs video catalog, provides search & channel filters, streams videos with HTTP 206 partial seeking, and lets you upload MP4 files from your computer.

---

## 2. Python SDK Usage (`buvaki_client.py`)

You can import and use `BuvakiClient` in your own Python projects (e.g., PyQt6, PySide6, CustomTkinter, wxPython, Kivy):

```python
from buvaki_client import BuvakiClient

# Initialize client
client = BuvakiClient("http://localhost:3000")

# 1. Authenticate (Guest or Password)
guest_session = client.guest_login(username="PythonCoder")
print(f"Logged in as {guest_session['user']['username']}")

# 2. List Longs (Videos)
longs = client.get_longs(sort="hot", channel="tech", limit=20)
for video in longs["items"]:
    print(f"[{video['id']}] {video['title']}")
    print(f"  Stream URL: {video['streamUrl']}")
    print(f"  Author: {video['author']['username']} | Likes: {video['score']}")

# 3. Stream a Video
stream_url = client.get_stream_url(longs["items"][0]["streamUrl"])
print("Stream URL for video player:", stream_url)

# 4. Upload Local Video & Publish
# upload_info = client.upload_media("/path/to/my_video.mp4", media_type="long")
# client.create_long(
#     title="My Python Project Showcase",
#     content="Recorded on desktop and published via Buvaki REST API",
#     video_url=upload_info["url"],
#     channel_name="tech",
#     media_id=upload_info["mediaId"]
# )

# 5. Comment on Video
# client.add_comment(longs["items"][0]["id"], "Great video! Streamed via Python desktop app.")

# 6. Vote / Like Video
# client.vote_post(longs["items"][0]["id"], direction="up")
```

---

## 3. High-Performance Video Player with PyQt6 / PySide6 & VLC

If you want an embedded video player inside your Python desktop window:

```bash
pip install PyQt6 python-vlc requests
```

Example snippet with embedded VLC video playback:
```python
import sys
import vlc
from PyQt6.QtWidgets import QApplication, QMainWindow, QWidget, QVBoxLayout, QPushButton
from buvaki_client import BuvakiClient

class VideoPlayerWindow(QMainWindow):
    def __init__(self, stream_url):
        super().__init__()
        self.setWindowTitle("Buvaki Embedded Player")
        self.resize(800, 500)
        
        self.video_frame = QWidget(self)
        self.setCentralWidget(self.video_frame)

        self.instance = vlc.Instance()
        self.player = self.instance.media_player_new()
        
        # Embed in window
        if sys.platform.startswith('linux'):
            self.player.set_xwindow(self.video_frame.winId())
        elif sys.platform == "win32":
            self.player.set_hwnd(self.video_frame.winId())
        elif sys.platform == "darwin":
            self.player.set_nsobject(int(self.video_frame.winId()))
            
        media = self.instance.media_new(stream_url)
        self.player.set_media(media)
        self.player.play()

if __name__ == "__main__":
    app = QApplication(sys.argv)
    client = BuvakiClient("http://localhost:3000")
    longs = client.get_longs(limit=1)
    if longs["items"]:
        url = client.get_stream_url(longs["items"][0]["streamUrl"])
        player = VideoPlayerWindow(url)
        player.show()
        sys.exit(app.exec())
```

---

## 4. REST API Endpoints Overview

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/health` | Server health and capability status |
| `GET` | `/api/docs` | Interactive Swagger API documentation |
| `GET` | `/api/openapi.json` | Full OpenAPI 3.0 specification |
| `POST` | `/api/v1/auth/guest` | Instant guest login |
| `POST` | `/api/v1/auth/login` | Password / handle login |
| `POST` | `/api/v1/auth/register` | Register new account |
| `GET` | `/api/v1/longs` | Feed of long videos (`?sort=hot\|new\|top&channel=...&q=...`) |
| `GET` | `/api/v1/longs/:id` | Video details and comments |
| `POST` | `/api/v1/longs` | Publish a long video |
| `POST` | `/api/v1/posts/:id/vote` | Upvote or downvote (`{"direction": "up"}`) |
| `GET` | `/api/v1/posts/:id/comments` | List comments for video |
| `POST` | `/api/v1/posts/:id/comments` | Add comment to video |
| `GET` | `/api/v1/channels` | List all community channels |
| `GET` | `/api/v1/search` | Search titles, content, and tags |
| `POST` | `/api/v1/media/upload` | Multipart file upload (300MB limit) |
| `GET` | `/api/media/stream/:filename` | Range streaming (HTTP 206) |

---

Founded by Jun Yasin. ©JunYasin · ©buvaki. All rights reserved.
