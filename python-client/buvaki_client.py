"""
Buvaki Python Client SDK
========================
Official lightweight Python client for interacting with the Buvaki platform.
Works with zero dependencies (uses standard library urllib, or 'requests' if installed).
Supports listing Longs, streaming video, uploading media, posting comments, voting, and user authentication.
"""

import os
import sys
import json
import mimetypes
from typing import Dict, List, Optional, Any, Union

# Hybrid HTTP transport: requests if available, otherwise built-in urllib
try:
    import requests
    USE_REQUESTS = True
except ImportError:
    import urllib.request
    import urllib.parse
    import urllib.error
    USE_REQUESTS = False

class BuvakiAPIError(Exception):
    """Exception raised when an API request fails."""
    def __init__(self, status_code: int, message: str, payload: Optional[Dict] = None):
        super().__init__(f"HTTP {status_code}: {message}")
        self.status_code = status_code
        self.message = message
        self.payload = payload or {}

class BuvakiClient:
    """
    Client for interacting with Buvaki REST API.
    
    Example:
        >>> client = BuvakiClient("http://localhost:3000")
        >>> client.guest_login()
        >>> longs = client.get_longs()
        >>> for video in longs.get('items', []):
        ...     print(video['title'], video.get('streamUrl'))
    """

    def __init__(self, base_url: str = "http://localhost:3000", token: Optional[str] = None):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.user: Optional[Dict[str, Any]] = None
        if USE_REQUESTS:
            self.session = requests.Session()
            self.session.headers.update({
                "User-Agent": "BuvakiPythonDesktop/1.0",
                "Accept": "application/json"
            })
            if self.token:
                self.session.headers["Authorization"] = f"Bearer {self.token}"

    def _update_auth_header(self):
        if USE_REQUESTS and hasattr(self, "session"):
            if self.token:
                self.session.headers["Authorization"] = f"Bearer {self.token}"
            else:
                self.session.headers.pop("Authorization", None)

    def _request(self, method: str, path: str, params: Optional[Dict] = None, json_data: Optional[Dict] = None, timeout: int = 30) -> Any:
        url = f"{self.base_url}{path}"
        
        # Format query parameters
        if params:
            clean_params = {k: v for k, v in params.items() if v is not None}
            if USE_REQUESTS:
                pass # requests handles params directly
            else:
                query_string = urllib.parse.urlencode(clean_params)
                url = f"{url}?{query_string}"

        if USE_REQUESTS:
            try:
                resp = self.session.request(
                    method=method,
                    url=url,
                    params=params,
                    json=json_data,
                    timeout=timeout
                )
            except Exception as e:
                raise BuvakiAPIError(0, f"Network error connecting to {url}: {e}")

            if not resp.ok:
                try:
                    err_data = resp.json()
                    msg = err_data.get("error") or err_data.get("message") or resp.text
                except Exception:
                    msg = resp.text or f"HTTP Error {resp.status_code}"
                raise BuvakiAPIError(resp.status_code, msg)

            if "application/json" in resp.headers.get("Content-Type", ""):
                return resp.json()
            return resp.text

        else:
            # Fallback to built-in urllib (0 external dependencies required)
            headers = {
                "User-Agent": "BuvakiPythonDesktop/1.0",
                "Accept": "application/json",
            }
            if self.token:
                headers["Authorization"] = f"Bearer {self.token}"

            data_bytes = None
            if json_data is not None:
                headers["Content-Type"] = "application/json"
                data_bytes = json.dumps(json_data).encode("utf-8")

            req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read().decode("utf-8")
                    content_type = resp.headers.get("Content-Type", "")
                    if "application/json" in content_type:
                        return json.loads(raw)
                    return raw
            except urllib.error.HTTPError as err:
                raw_err = err.read().decode("utf-8", errors="ignore")
                try:
                    err_json = json.loads(raw_err)
                    msg = err_json.get("error") or err_json.get("message") or raw_err
                except Exception:
                    msg = raw_err or str(err)
                raise BuvakiAPIError(err.code, msg)
            except Exception as e:
                raise BuvakiAPIError(0, f"Network error connecting to {url}: {e}")

    # ==========================================
    # SYSTEM & HEALTH
    # ==========================================

    def health(self) -> Dict[str, Any]:
        """Check API server health, version, and capabilities."""
        return self._request("GET", "/api/v1/health")

    # ==========================================
    # AUTHENTICATION
    # ==========================================

    def guest_login(self, username: Optional[str] = None) -> Dict[str, Any]:
        """
        Instant guest login for native desktop applications.
        Returns user info and session token.
        """
        payload = {}
        if username:
            payload["username"] = username
        data = self._request("POST", "/api/v1/auth/guest", json_data=payload)
        self.token = data.get("token")
        self.user = data.get("user")
        self._update_auth_header()
        return data

    def login(self, email_or_handle: str, password: str) -> Dict[str, Any]:
        """Log in with existing email/handle and password."""
        payload = {"email": email_or_handle, "password": password}
        data = self._request("POST", "/api/v1/auth/login", json_data=payload)
        self.token = data.get("token")
        self.user = data.get("user")
        self._update_auth_header()
        return data

    def register(self, email: str, username: str, password: str, handle: Optional[str] = None) -> Dict[str, Any]:
        """Register a new user account."""
        payload = {
            "email": email,
            "username": username,
            "password": password,
            "handle": handle or username.lower().replace(" ", "")
        }
        data = self._request("POST", "/api/v1/auth/register", json_data=payload)
        self.token = data.get("token")
        self.user = data.get("user")
        self._update_auth_header()
        return data

    def get_me(self) -> Dict[str, Any]:
        """Get currently authenticated user details."""
        return self._request("GET", "/api/v1/auth/me")

    def logout(self):
        """Clear current session."""
        try:
            self._request("POST", "/api/v1/auth/logout")
        except Exception:
            pass
        self.token = None
        self.user = None
        self._update_auth_header()

    # ==========================================
    # LONGS (VIDEOS) - PRIMARY APPLICATION CORE
    # ==========================================

    def get_longs(
        self,
        sort: str = "hot",
        channel: Optional[str] = None,
        search: Optional[str] = None,
        tag: Optional[str] = None,
        limit: int = 50,
        offset: int = 0
    ) -> Dict[str, Any]:
        """
        Fetch long-form video feed.
        
        Args:
            sort: 'hot' | 'new' | 'top' | 'discussed'
            channel: Filter by channel name (e.g. 'tech', 'cyberpunk', 'photography')
            search: Search keyword
            tag: Filter by tag
            limit: Page size (default 50)
            offset: Offset for pagination
        """
        params = {"sort": sort, "limit": limit, "offset": offset}
        if channel:
            params["channel"] = channel
        if search:
            params["q"] = search
        if tag:
            params["tag"] = tag
        return self._request("GET", "/api/v1/longs", params=params)

    def get_long(self, video_id: str) -> Dict[str, Any]:
        """Get details for a single long video including playback URLs and comments."""
        return self._request("GET", f"/api/v1/longs/{video_id}")

    def create_long(
        self,
        title: str,
        content: str = "",
        video_url: str = "",
        thumbnail_url: Optional[str] = None,
        duration: Optional[int] = None,
        tags: Optional[List[str]] = None,
        channel_name: str = "tech",
        media_id: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Publish a new long-form video.
        """
        payload = {
            "title": title,
            "content": content,
            "videoUrl": video_url,
            "imageUrl": thumbnail_url or "",
            "duration": duration or 120,
            "tags": tags or ["#longvideo"],
            "subBuvakiName": channel_name,
            "mediaId": media_id,
            "type": "long",
            "isLong": True
        }
        return self._request("POST", "/api/v1/longs", json_data=payload)

    # ==========================================
    # GENERAL POSTS & FEEDS
    # ==========================================

    def get_posts(
        self,
        post_type: Optional[str] = None,
        sort: str = "hot",
        channel: Optional[str] = None,
        search: Optional[str] = None,
        limit: int = 50,
        offset: int = 0
    ) -> Dict[str, Any]:
        """Fetch general posts (text, images, polls, longs)."""
        params = {"sort": sort, "limit": limit, "offset": offset}
        if post_type:
            params["type"] = post_type
        if channel:
            params["channel"] = channel
        if search:
            params["q"] = search
        return self._request("GET", "/api/v1/posts", params=params)

    def get_post(self, post_id: str) -> Dict[str, Any]:
        """Get single post by ID."""
        return self._request("GET", f"/api/v1/posts/{post_id}")

    def create_post(self, post_data: Dict[str, Any]) -> Dict[str, Any]:
        """Create a new post."""
        return self._request("POST", "/api/v1/posts", json_data=post_data)

    def delete_post(self, post_id: str) -> Dict[str, Any]:
        """Delete a post by ID."""
        return self._request("DELETE", f"/api/v1/posts/{post_id}")

    def vote_post(self, post_id: str, direction: str = "up") -> Dict[str, Any]:
        """Vote on a post ('up' | 'down' | 'unvote')."""
        return self._request("POST", f"/api/v1/posts/{post_id}/vote", json_data={"direction": direction})

    # ==========================================
    # COMMENTS
    # ==========================================

    def get_comments(self, post_id: str) -> List[Dict[str, Any]]:
        """Fetch all comments for a post or video."""
        data = self._request("GET", f"/api/v1/posts/{post_id}/comments")
        return data.get("comments", [])

    def add_comment(self, post_id: str, content: str, parent_id: Optional[str] = None) -> Dict[str, Any]:
        """Add a comment or reply to a post or video."""
        payload = {"content": content}
        if parent_id:
            payload["parentId"] = parent_id
        return self._request("POST", f"/api/v1/posts/{post_id}/comments", json_data=payload)

    # ==========================================
    # CHANNELS (SUB-BUVAKIS)
    # ==========================================

    def get_channels(self) -> List[Dict[str, Any]]:
        """Get all available community channels."""
        data = self._request("GET", "/api/v1/channels")
        return data.get("channels", [])

    def get_channel(self, channel_id: str) -> Dict[str, Any]:
        """Get channel details and its videos."""
        return self._request("GET", f"/api/v1/channels/{channel_id}")

    # ==========================================
    # SEARCH
    # ==========================================

    def search(self, query: str, content_type: str = "long") -> Dict[str, Any]:
        """Search videos and posts across titles, descriptions, and tags."""
        return self._request("GET", "/api/v1/search", params={"q": query, "type": content_type})

    # ==========================================
    # MEDIA UPLOADS & STREAMING
    # ==========================================

    def upload_media(
        self,
        file_path: str,
        media_type: str = "long",
        post_id: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Upload local video or image file to Buvaki server media vault.
        """
        if not os.path.exists(file_path):
            raise FileNotFoundError(f"File not found: {file_path}")

        filename = os.path.basename(file_path)
        url = f"{self.base_url}/api/v1/media/upload"

        if USE_REQUESTS:
            with open(file_path, "rb") as f:
                files = {"file": (filename, f)}
                data = {
                    "type": media_type,
                    "userId": self.user.get("id") if self.user else "desktop_user",
                    "userHandle": self.user.get("handle") if self.user else "desktop",
                }
                if post_id:
                    data["postId"] = post_id
                resp = self.session.post(url, files=files, data=data, timeout=300)
                if not resp.ok:
                    raise BuvakiAPIError(resp.status_code, f"Media upload failed: {resp.text}")
                result = resp.json()
        else:
            # Multipart form upload with urllib
            boundary = f"----WebKitFormBoundaryBuvaki{os.urandom(8).hex()}"
            content_type_file = mimetypes.guess_type(file_path)[0] or "video/mp4"
            
            body = bytearray()
            # File part
            body.extend(f"--{boundary}\\r\\n".encode("utf-8"))
            body.extend(f'Content-Disposition: form-data; name="file"; filename="{filename}"\\r\\n'.encode("utf-8"))
            body.extend(f"Content-Type: {content_type_file}\\r\\n\\r\\n".encode("utf-8"))
            with open(file_path, "rb") as f:
                body.extend(f.read())
            body.extend(b"\\r\\n")

            # Form fields
            user_id = self.user.get("id") if self.user else "desktop_user"
            for k, v in [("type", media_type), ("userId", user_id), ("userHandle", "desktop")]:
                body.extend(f"--{boundary}\\r\\n".encode("utf-8"))
                body.extend(f'Content-Disposition: form-data; name="{k}"\\r\\n\\r\\n{v}\\r\\n'.encode("utf-8"))
            if post_id:
                body.extend(f"--{boundary}\\r\\n".encode("utf-8"))
                body.extend(f'Content-Disposition: form-data; name="postId"\\r\\n\\r\\n{post_id}\\r\\n'.encode("utf-8"))
            body.extend(f"--{boundary}--\\r\\n".encode("utf-8"))

            headers = {
                "User-Agent": "BuvakiPythonDesktop/1.0",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
            }
            if self.token:
                headers["Authorization"] = f"Bearer {self.token}"

            req = urllib.request.Request(url, data=bytes(body), headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=300) as resp:
                result = json.loads(resp.read().decode("utf-8"))

        if "streamUrl" in result:
            result["absoluteStreamUrl"] = f"{self.base_url}{result['streamUrl']}"
        return result

    def get_stream_url(self, relative_url_or_filename: str) -> str:
        """Resolve any media URL or filename into a fully qualified HTTP 206 streaming URL."""
        if relative_url_or_filename.startswith("http://") or relative_url_or_filename.startswith("https://"):
            return relative_url_or_filename
        clean = relative_url_or_filename.replace("/uploads/", "").replace("/api/media/stream/", "")
        return f"{self.base_url}/api/media/stream/{clean}"

if __name__ == "__main__":
    url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000"
    print("Testing BuvakiClient against", url)
    client = BuvakiClient(url)
    try:
        health = client.health()
        print("✓ Healthcheck:", health.get("status"), "-", health.get("description"))
        guest = client.guest_login("PythonNativeExplorer")
        print("✓ Logged in as Guest:", guest.get("user", {}).get("username"), f"(Token: {client.token[:15]}...)")
        longs = client.get_longs(limit=5)
        print(f"✓ Retrieved {len(longs.get('items', []))} Longs from Buvaki server:")
        for idx, item in enumerate(longs.get("items", [])[:3], 1):
            print(f"   {idx}. {item.get('title')}")
            print(f"      Stream URL: {item.get('streamUrl')}")
            print(f"      Score: {item.get('score')} | Views: {item.get('views')}")
        print("\\nAll client tests passed successfully!")
    except Exception as e:
        print("Test error:", e)
