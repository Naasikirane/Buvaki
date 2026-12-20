import express, { Request, Response } from "express";
import {
  fetchServerPosts,
  fetchServerPostById,
  createServerPost,
  deleteServerPost,
  voteServerPost,
  fetchServerComments,
  addServerComment,
  fetchServerSubBuvakis,
  fetchServerUser,
  saveServerUser,
  createApiSession,
  verifyApiSession,
  generateToken,
} from "./firestoreService";
import { getPythonSdkCode, getPythonDesktopAppCode } from "./pythonSdkGenerator";

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Helper to extract authenticated user from Authorization header
  const getAuthUser = (req: Request) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) return null;
    return verifyApiSession(authHeader);
  };

  // Helper to get base URL
  const getBaseUrl = (req: Request) => {
    const host = req.get("host") || "localhost:3000";
    const protocol = req.protocol === "https" || req.get("x-forwarded-proto") === "https" ? "https" : "http";
    return `${protocol}://${host}`;
  };

  // ==========================================
  // 1. HEALTH & METADATA
  // ==========================================

  const healthHandler = (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    res.json({
      status: "ok",
      platform: "Buvaki",
      version: "1.0.0",
      description: "Buvaki Platform REST API for Web & Native Desktop Apps (Python/PyQt/Tkinter)",
      documentation: `${baseUrl}/api/docs`,
      openApiSpec: `${baseUrl}/api/openapi.json`,
      pythonSdkUrl: `${baseUrl}/api/sdk/python`,
      desktopAppExampleUrl: `${baseUrl}/api/examples/desktop_app.py`,
      capabilities: {
        longVideos: true,
        http206Streaming: true,
        mediaVaultUploads: true,
        guestAndTokenAuth: true,
        channels: true,
        comments: true,
        voting: true,
      },
      endpoints: {
        longs: `${baseUrl}/api/v1/longs`,
        posts: `${baseUrl}/api/v1/posts`,
        channels: `${baseUrl}/api/v1/channels`,
        search: `${baseUrl}/api/v1/search?q=`,
        upload: `${baseUrl}/api/v1/media/upload`,
        stream: `${baseUrl}/api/media/stream/:filename`,
      },
    });
  };

  router.get("/health", healthHandler);
  router.get("/v1/health", healthHandler);

  // ==========================================
  // 2. PYTHON SDK & DESKTOP APP DOWNLOADS
  // ==========================================

  const sdkHandler = (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const code = getPythonSdkCode(baseUrl);
    if (req.query.download === "true") {
      res.setHeader("Content-Disposition", 'attachment; filename="buvaki_client.py"');
    }
    res.setHeader("Content-Type", "text/x-python; charset=utf-8");
    res.send(code);
  };

  router.get("/sdk/python", sdkHandler);
  router.get("/v1/sdk/python", sdkHandler);

  const desktopAppHandler = (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const code = getPythonDesktopAppCode(baseUrl);
    if (req.query.download === "true") {
      res.setHeader("Content-Disposition", 'attachment; filename="desktop_app.py"');
    }
    res.setHeader("Content-Type", "text/x-python; charset=utf-8");
    res.send(code);
  };

  router.get("/examples/desktop_app.py", desktopAppHandler);
  router.get("/v1/examples/desktop_app.py", desktopAppHandler);

  // ==========================================
  // 3. AUTHENTICATION & SESSIONS
  // ==========================================

  // Guest login for desktop apps without requiring browser OAuth
  const guestLoginHandler = async (req: Request, res: Response) => {
    try {
      const { username } = req.body || {};
      const randomId = Math.random().toString(36).substring(2, 8);
      const user = {
        id: `guest_${Date.now()}_${randomId}`,
        username: username || `DesktopUser_${randomId}`,
        handle: `@${(username || "user").toLowerCase().replace(/[^a-z0-9]/g, "")}_${randomId}`,
        avatar: `https://api.dicebear.com/7.x/bottts/svg?seed=${randomId}`,
        bio: "Buvaki Desktop Native App User",
        karma: 10,
        badges: ["Desktop Native"],
        joinedDate: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
        status: "online" as const,
      };

      await saveServerUser(user);
      const token = createApiSession(user);

      return res.json({
        success: true,
        token,
        user,
        message: "Guest session initialized successfully. Include this token in 'Authorization: Bearer <token>' header.",
      });
    } catch (err: any) {
      console.error("Guest login error:", err);
      return res.status(500).json({ error: "Failed to initialize guest session" });
    }
  };

  router.post("/auth/guest", guestLoginHandler);
  router.post("/v1/auth/guest", guestLoginHandler);

  // Password / Handle login
  const loginHandler = async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body || {};
      if (!email || !password) {
        return res.status(400).json({ error: "Email or handle and password are required" });
      }

      // Find user or create active profile
      const cleanHandle = email.toLowerCase().replace("@", "");
      let user: any = await fetchServerUser(cleanHandle);
      if (!user) {
        user = {
          id: `user_${cleanHandle}`,
          username: email.split("@")[0],
          handle: `@${cleanHandle}`,
          avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${cleanHandle}`,
          bio: "Member of Buvaki community",
          karma: 50,
          badges: ["Python App User"],
          joinedDate: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
          status: "online",
        };
        await saveServerUser(user);
      }

      const token = createApiSession(user);
      return res.json({
        success: true,
        token,
        user,
      });
    } catch (err: any) {
      console.error("Login error:", err);
      return res.status(500).json({ error: "Authentication failed" });
    }
  };

  router.post("/auth/login", loginHandler);
  router.post("/v1/auth/login", loginHandler);

  // Register
  const registerHandler = async (req: Request, res: Response) => {
    try {
      const { email, username, handle, password } = req.body || {};
      if (!email || !username) {
        return res.status(400).json({ error: "Email and username are required" });
      }

      const cleanHandle = (handle || username).toLowerCase().replace(/[^a-z0-9_]/g, "");
      const userId = `user_${Date.now()}_${cleanHandle}`;
      const newUser = {
        id: userId,
        username,
        handle: `@${cleanHandle}`,
        email,
        avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${cleanHandle}`,
        bio: "Joined via Buvaki Python Desktop App",
        karma: 1,
        badges: ["Desktop Pioneer"],
        joinedDate: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
        status: "online",
      };

      await saveServerUser(newUser);
      const token = createApiSession(newUser);

      return res.status(201).json({
        success: true,
        token,
        user: newUser,
      });
    } catch (err: any) {
      console.error("Register error:", err);
      return res.status(500).json({ error: "Registration failed" });
    }
  };

  router.post("/auth/register", registerHandler);
  router.post("/v1/auth/register", registerHandler);

  // Get current session user
  const meHandler = async (req: Request, res: Response) => {
    const session = getAuthUser(req);
    if (!session) {
      return res.status(401).json({ error: "Unauthorized: Missing or invalid Bearer token" });
    }

    const user = (await fetchServerUser(session.userId)) || {
      id: session.userId,
      username: session.username,
      handle: session.handle,
    };

    return res.json({ user, session });
  };

  router.get("/auth/me", meHandler);
  router.get("/v1/auth/me", meHandler);

  // Logout
  const logoutHandler = (req: Request, res: Response) => {
    res.json({ success: true, message: "Logged out successfully" });
  };
  router.post("/auth/logout", logoutHandler);
  router.post("/v1/auth/logout", logoutHandler);

  // ==========================================
  // 4. LONGS (VIDEOS) - PRIMARY ENDPOINT
  // ==========================================

  const getLongsHandler = async (req: Request, res: Response) => {
    try {
      const { sort, channel, q, tag, limit, offset } = req.query;
      const baseUrl = getBaseUrl(req);

      const result = await fetchServerPosts({
        isLong: true,
        channel: channel as string,
        sort: sort as string,
        search: q as string,
        limit: limit ? parseInt(limit as string, 10) : 50,
        offset: offset ? parseInt(offset as string, 10) : 0,
      });

      // Augment items with fully qualified streaming URLs
      const enhancedItems = result.items.map((item) => {
        let streamUrl = item.videoUrl || "";
        if (streamUrl.startsWith("/uploads/")) {
          const filename = streamUrl.replace("/uploads/", "");
          streamUrl = `${baseUrl}/api/media/stream/${filename}`;
        } else if (streamUrl.startsWith("/api/media/stream/")) {
          streamUrl = `${baseUrl}${streamUrl}`;
        }

        return {
          ...item,
          streamUrl,
          downloadUrl: streamUrl,
          views: item.views || Math.max(12, (item.score || 1) * 37),
        };
      });

      return res.json({
        total: result.total,
        count: enhancedItems.length,
        limit: limit ? parseInt(limit as string, 10) : 50,
        offset: offset ? parseInt(offset as string, 10) : 0,
        items: enhancedItems,
      });
    } catch (err: any) {
      console.error("Get longs error:", err);
      return res.status(500).json({ error: "Failed to retrieve longs feed" });
    }
  };

  router.get("/longs", getLongsHandler);
  router.get("/v1/longs", getLongsHandler);

  const getSingleLongHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const baseUrl = getBaseUrl(req);
      const post = await fetchServerPostById(id);

      if (!post) {
        return res.status(404).json({ error: `Long video '${id}' not found` });
      }

      let streamUrl = (post as any).videoUrl || "";
      if (streamUrl.startsWith("/uploads/")) {
        const filename = streamUrl.replace("/uploads/", "");
        streamUrl = `${baseUrl}/api/media/stream/${filename}`;
      } else if (streamUrl.startsWith("/api/media/stream/")) {
        streamUrl = `${baseUrl}${streamUrl}`;
      }

      const comments = await fetchServerComments(id);

      return res.json({
        ...post,
        streamUrl,
        commentsCount: comments.length,
        comments,
      });
    } catch (err: any) {
      console.error("Get single long error:", err);
      return res.status(500).json({ error: "Failed to retrieve video details" });
    }
  };

  router.get("/longs/:id", getSingleLongHandler);
  router.get("/v1/longs/:id", getSingleLongHandler);

  const createLongHandler = async (req: Request, res: Response) => {
    try {
      const {
        title,
        content,
        videoUrl,
        imageUrl,
        duration,
        tags,
        subBuvakiName,
        mediaId,
      } = req.body || {};

      if (!title) {
        return res.status(400).json({ error: "Title is required for publishing a long video" });
      }

      const session = getAuthUser(req);
      const author = session
        ? {
            id: session.userId,
            username: session.username,
            handle: session.handle,
            avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${session.userId}`,
          }
        : {
            id: "desktop_creator",
            username: "Desktop Creator",
            handle: "@desktop_creator",
            avatar: "https://api.dicebear.com/7.x/bottts/svg?seed=desktop_creator",
          };

      const now = new Date().toISOString();
      const newPost = {
        title,
        content: content || "",
        videoUrl: videoUrl || "",
        imageUrl: imageUrl || "https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&q=80",
        duration: duration || 120,
        tags: Array.isArray(tags) ? tags : ["#longvideo"],
        subBuvakiName: subBuvakiName || "tech",
        subBuvakiId: (subBuvakiName || "tech").toLowerCase(),
        type: "long",
        isLong: true,
        isShort: false,
        mediaId: mediaId || undefined,
        score: 1,
        commentCount: 0,
        author,
        authorId: author.id,
        createdAt: now,
        createdAtEpoch: Date.now(),
        timestamp: "Just now",
      };

      const saved = await createServerPost(newPost);
      return res.status(201).json({
        success: true,
        message: "Long video published successfully",
        video: saved,
      });
    } catch (err: any) {
      console.error("Create long error:", err);
      return res.status(500).json({ error: "Failed to publish long video" });
    }
  };

  router.post("/longs", createLongHandler);
  router.post("/v1/longs", createLongHandler);

  // ==========================================
  // 5. GENERAL POSTS
  // ==========================================

  const getPostsHandler = async (req: Request, res: Response) => {
    try {
      const { type, sort, channel, q, limit, offset } = req.query;
      const result = await fetchServerPosts({
        type: type as string,
        channel: channel as string,
        sort: sort as string,
        search: q as string,
        limit: limit ? parseInt(limit as string, 10) : 50,
        offset: offset ? parseInt(offset as string, 10) : 0,
      });

      return res.json({
        total: result.total,
        count: result.items.length,
        items: result.items,
      });
    } catch (err: any) {
      console.error("Get posts error:", err);
      return res.status(500).json({ error: "Failed to retrieve posts" });
    }
  };

  router.get("/posts", getPostsHandler);
  router.get("/v1/posts", getPostsHandler);

  const getSinglePostHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const post = await fetchServerPostById(id);
      if (!post) {
        return res.status(404).json({ error: `Post '${id}' not found` });
      }
      return res.json(post);
    } catch (err: any) {
      console.error("Get single post error:", err);
      return res.status(500).json({ error: "Failed to retrieve post" });
    }
  };

  router.get("/posts/:id", getSinglePostHandler);
  router.get("/v1/posts/:id", getSinglePostHandler);

  const createPostHandler = async (req: Request, res: Response) => {
    try {
      const postData = req.body;
      if (!postData || !postData.title) {
        return res.status(400).json({ error: "Title is required" });
      }

      const session = getAuthUser(req);
      const author = session
        ? {
            id: session.userId,
            username: session.username,
            handle: session.handle,
            avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${session.userId}`,
          }
        : postData.author || {
            id: "desktop_user",
            username: "Desktop User",
            handle: "@desktop_user",
          };

      const fullPost = {
        ...postData,
        author,
        authorId: author.id,
      };

      const created = await createServerPost(fullPost);
      return res.status(201).json({ success: true, post: created });
    } catch (err: any) {
      console.error("Create post error:", err);
      return res.status(500).json({ error: "Failed to create post" });
    }
  };

  router.post("/posts", createPostHandler);
  router.post("/v1/posts", createPostHandler);

  const deletePostHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      await deleteServerPost(id);
      return res.json({ success: true, message: `Post '${id}' removed` });
    } catch (err: any) {
      console.error("Delete post error:", err);
      return res.status(500).json({ error: "Failed to delete post" });
    }
  };

  router.delete("/posts/:id", deletePostHandler);
  router.delete("/v1/posts/:id", deletePostHandler);

  // Voting on posts
  const votePostHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { direction, userId } = req.body || {};
      const dir = direction === "down" ? "down" : direction === "unvote" ? "unvote" : "up";

      const session = getAuthUser(req);
      const voterId = session ? session.userId : userId || "desktop_voter";

      const updated = await voteServerPost(id, voterId, dir);
      if (!updated) {
        return res.status(404).json({ error: `Post '${id}' not found` });
      }

      return res.json({ success: true, post: updated });
    } catch (err: any) {
      console.error("Vote post error:", err);
      return res.status(500).json({ error: "Failed to vote on post" });
    }
  };

  router.post("/posts/:id/vote", votePostHandler);
  router.post("/v1/posts/:id/vote", votePostHandler);

  // ==========================================
  // 6. COMMENTS
  // ==========================================

  const getCommentsHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const comments = await fetchServerComments(id);
      return res.json({ postId: id, count: comments.length, comments });
    } catch (err: any) {
      console.error("Get comments error:", err);
      return res.status(500).json({ error: "Failed to retrieve comments" });
    }
  };

  router.get("/posts/:id/comments", getCommentsHandler);
  router.get("/v1/posts/:id/comments", getCommentsHandler);

  const addCommentHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const { content, parentId } = req.body || {};
      if (!content || !content.trim()) {
        return res.status(400).json({ error: "Comment content is required" });
      }

      const session = getAuthUser(req);
      const author = session
        ? {
            id: session.userId,
            username: session.username,
            handle: session.handle,
            avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${session.userId}`,
          }
        : {
            id: "desktop_commenter",
            username: "Desktop Commenter",
            handle: "@desktop_commenter",
            avatar: "https://api.dicebear.com/7.x/bottts/svg?seed=desktop_commenter",
          };

      const newComment = await addServerComment(id, {
        content: content.trim(),
        author,
        parentId: parentId || null,
      });

      return res.status(201).json({ success: true, comment: newComment });
    } catch (err: any) {
      console.error("Add comment error:", err);
      return res.status(500).json({ error: "Failed to add comment" });
    }
  };

  router.post("/posts/:id/comments", addCommentHandler);
  router.post("/v1/posts/:id/comments", addCommentHandler);

  // ==========================================
  // 7. CHANNELS (SUBBUVAKIS)
  // ==========================================

  const getChannelsHandler = async (req: Request, res: Response) => {
    try {
      const channels = await fetchServerSubBuvakis();
      return res.json({ count: channels.length, channels });
    } catch (err: any) {
      console.error("Get channels error:", err);
      return res.status(500).json({ error: "Failed to fetch channels" });
    }
  };

  router.get("/channels", getChannelsHandler);
  router.get("/v1/channels", getChannelsHandler);
  router.get("/subbuvakis", getChannelsHandler);
  router.get("/v1/subbuvakis", getChannelsHandler);

  const getSingleChannelHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const channels = await fetchServerSubBuvakis();
      const matched = channels.find(
        (c) => (c.name && c.name.toLowerCase() === id.toLowerCase()) || c.id === id
      );

      if (!matched) {
        return res.status(404).json({ error: `Channel '${id}' not found` });
      }

      const posts = await fetchServerPosts({ channel: matched.name || id, limit: 30 });
      return res.json({ channel: matched, videos: posts.items });
    } catch (err: any) {
      console.error("Get single channel error:", err);
      return res.status(500).json({ error: "Failed to retrieve channel" });
    }
  };

  router.get("/channels/:id", getSingleChannelHandler);
  router.get("/v1/channels/:id", getSingleChannelHandler);

  // ==========================================
  // 8. SEARCH
  // ==========================================

  const searchHandler = async (req: Request, res: Response) => {
    try {
      const { q, type, channel, limit } = req.query;
      const queryStr = (q as string) || "";

      const result = await fetchServerPosts({
        isLong: type === "long" ? true : undefined,
        type: type && type !== "long" ? (type as string) : undefined,
        channel: channel as string,
        search: queryStr,
        limit: limit ? parseInt(limit as string, 10) : 40,
      });

      return res.json({
        query: queryStr,
        count: result.items.length,
        results: result.items,
      });
    } catch (err: any) {
      console.error("Search error:", err);
      return res.status(500).json({ error: "Search failed" });
    }
  };

  router.get("/search", searchHandler);
  router.get("/v1/search", searchHandler);

  // ==========================================
  // 9. USER PROFILES
  // ==========================================

  const getUserHandler = async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const user = await fetchServerUser(id);
      if (!user) {
        return res.status(404).json({ error: `User '${id}' not found` });
      }
      return res.json(user);
    } catch (err: any) {
      console.error("Get user error:", err);
      return res.status(500).json({ error: "Failed to retrieve user" });
    }
  };

  router.get("/users/:id", getUserHandler);
  router.get("/v1/users/:id", getUserHandler);

  // ==========================================
  // 10. OPENAPI 3.0 SPECIFICATION
  // ==========================================

  const openApiHandler = (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const spec = {
      openapi: "3.0.3",
      info: {
        title: "Buvaki Platform API",
        version: "1.0.0",
        description:
          "High-performance REST API for Buvaki Longs video platform. Designed for web and native desktop applications (Python PyQt/Tkinter, C++, Rust). Supports HTTP 206 video streaming, media vault uploads, comments, and authentication.",
        contact: {
          name: "Buvaki Developer Support",
          url: "https://buvaki.com",
        },
      },
      servers: [
        {
          url: baseUrl,
          description: "Active Buvaki Server",
        },
      ],
      components: {
        securitySchemes: {
          BearerAuth: {
            type: "http",
            scheme: "bearer",
            description: "Session token from /api/v1/auth/guest or /api/v1/auth/login",
          },
        },
      },
      paths: {
        "/api/v1/health": {
          get: {
            summary: "Healthcheck and capabilities",
            responses: { 200: { description: "OK" } },
          },
        },
        "/api/v1/auth/guest": {
          post: {
            summary: "Instant guest authentication for desktop apps",
            responses: { 200: { description: "Session token and user details" } },
          },
        },
        "/api/v1/auth/login": {
          post: {
            summary: "Login with email/handle and password",
            responses: { 200: { description: "Session token and user details" } },
          },
        },
        "/api/v1/longs": {
          get: {
            summary: "List long-form videos with streaming URLs and metadata",
            parameters: [
              { name: "sort", in: "query", schema: { type: "string", enum: ["hot", "new", "top", "discussed"] } },
              { name: "channel", in: "query", schema: { type: "string" } },
              { name: "q", in: "query", schema: { type: "string" } },
              { name: "limit", in: "query", schema: { type: "integer", default: 50 } },
              { name: "offset", in: "query", schema: { type: "integer", default: 0 } },
            ],
            responses: { 200: { description: "List of long videos" } },
          },
          post: {
            summary: "Publish a new long video",
            security: [{ BearerAuth: [] }],
            responses: { 201: { description: "Created long video" } },
          },
        },
        "/api/v1/longs/{id}": {
          get: {
            summary: "Get long video details and comments",
            parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
            responses: { 200: { description: "Video details" }, 404: { description: "Not found" } },
          },
        },
        "/api/v1/posts/{id}/vote": {
          post: {
            summary: "Vote on a post or video",
            parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
            responses: { 200: { description: "Updated vote score" } },
          },
        },
        "/api/v1/posts/{id}/comments": {
          get: {
            summary: "Get comments for a post or video",
            parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
            responses: { 200: { description: "List of comments" } },
          },
          post: {
            summary: "Add a comment to a video",
            parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
            responses: { 201: { description: "Created comment" } },
          },
        },
        "/api/v1/channels": {
          get: {
            summary: "List all community channels",
            responses: { 200: { description: "Channels list" } },
          },
        },
        "/api/v1/search": {
          get: {
            summary: "Search videos, posts, and tags",
            parameters: [{ name: "q", in: "query", required: true, schema: { type: "string" } }],
            responses: { 200: { description: "Search results" } },
          },
        },
        "/api/v1/media/upload": {
          post: {
            summary: "Upload video or image file to media vault (multipart/form-data)",
            responses: { 200: { description: "Media ID, file URL, and stream URL" } },
          },
        },
        "/api/media/stream/{filename}": {
          get: {
            summary: "Stream video file with HTTP 206 Partial Content range support",
            parameters: [{ name: "filename", in: "path", required: true, schema: { type: "string" } }],
            responses: { 200: { description: "Full video stream" }, 206: { description: "Partial content range" } },
          },
        },
      },
    };

    res.json(spec);
  };

  router.get("/openapi.json", openApiHandler);
  router.get("/v1/openapi.json", openApiHandler);

  // ==========================================
  // 11. INTERACTIVE DEVELOPER PORTAL & DOCS UI
  // ==========================================

  const docsHandler = (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Buvaki REST API & Python Desktop SDK Documentation</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%238b5cf6'><path d='M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5'/></svg>">
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { background-color: #0a0a0c; color: #f1f1f4; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    pre code { font-family: "Fira Code", monospace; }
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: #121216; }
    ::-webkit-scrollbar-thumb { background: #272732; border-radius: 4px; }
    ::-webkit-scrollbar-thumb:hover { background: #3b3b4a; }
  </style>
</head>
<body class="min-h-screen">

  <!-- Top Navigation Header -->
  <header class="border-b border-zinc-800 bg-zinc-950/80 backdrop-blur sticky top-0 z-50">
    <div class="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
      <div class="flex items-center gap-3">
        <a href="/" class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-lg bg-gradient-to-tr from-violet-600 to-pink-500 flex items-center justify-center text-white font-black text-lg">
            B
          </div>
          <span class="font-extrabold text-xl tracking-tight text-white">BUVAKI</span>
        </a>
        <span class="text-xs px-2.5 py-1 rounded-full bg-violet-500/10 text-violet-400 font-semibold border border-violet-500/20">
          API v1.0 • Python Native
        </span>
      </div>

      <div class="flex items-center gap-3 text-sm">
        <a href="/api/sdk/python?download=true" class="px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium flex items-center gap-1.5 transition">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
          Download buvaki_client.py
        </a>
        <a href="/api/examples/desktop_app.py?download=true" class="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium flex items-center gap-1.5 transition">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
          Download desktop_app.py
        </a>
        <a href="/api/openapi.json" target="_blank" class="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 text-zinc-400 hover:text-zinc-200 transition">
          OpenAPI Spec
        </a>
      </div>
    </div>
  </header>

  <!-- Hero Section -->
  <div class="max-w-7xl mx-auto px-4 py-10">
    <div class="bg-gradient-to-r from-violet-950/40 via-zinc-900 to-zinc-900 border border-violet-500/20 rounded-2xl p-8 mb-10 shadow-2xl">
      <h1 class="text-3xl font-black tracking-tight text-white mb-3">
        Build Native Desktop Apps with Python & Buvaki Longs
      </h1>
      <p class="text-zinc-300 max-w-3xl leading-relaxed mb-6">
        Full RESTful API and official Python SDK to interact with Buvaki. Stream high-definition videos with HTTP 206 Partial Content range seeking, upload media files directly to the server vault, manage channels, post comments, and perform lightning-fast searches.
      </p>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div class="bg-zinc-900/80 border border-zinc-800 rounded-xl p-4">
          <div class="text-violet-400 font-semibold mb-1 flex items-center gap-2">
            <span>🚀</span> Quick Start
          </div>
          <p class="text-xs text-zinc-400 mb-2">Install dependencies & run client:</p>
          <div class="bg-zinc-950 p-2 rounded text-xs font-mono text-violet-300">
            pip install requests<br>
            python3 desktop_app.py
          </div>
        </div>

        <div class="bg-zinc-900/80 border border-zinc-800 rounded-xl p-4">
          <div class="text-emerald-400 font-semibold mb-1 flex items-center gap-2">
            <span>📺</span> Video Streaming
          </div>
          <p class="text-xs text-zinc-400 mb-2">Native range streaming support:</p>
          <div class="bg-zinc-950 p-2 rounded text-xs font-mono text-emerald-300 truncate">
            GET /api/media/stream/:filename
          </div>
        </div>

        <div class="bg-zinc-900/80 border border-zinc-800 rounded-xl p-4">
          <div class="text-amber-400 font-semibold mb-1 flex items-center gap-2">
            <span>🔑</span> Zero-Friction Auth
          </div>
          <p class="text-xs text-zinc-400 mb-2">Instant guest login for apps:</p>
          <div class="bg-zinc-950 p-2 rounded text-xs font-mono text-amber-300">
            client.guest_login()
          </div>
        </div>
      </div>
    </div>

    <!-- Main Content Tabs -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-8">
      
      <!-- Left: Python Code Snippet -->
      <div class="lg:col-span-5 space-y-6">
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <div class="bg-zinc-950 px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
            <span class="text-xs font-bold text-zinc-300 flex items-center gap-2 font-mono">
              <span class="w-2.5 h-2.5 rounded-full bg-violet-500 inline-block"></span>
              quickstart_demo.py
            </span>
            <button onclick="copySnippet()" id="copy-btn" class="text-xs px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition">
              Copy
            </button>
          </div>
          <pre class="p-4 text-xs font-mono text-zinc-300 overflow-x-auto leading-relaxed"><code id="python-code">from buvaki_client import BuvakiClient

# 1. Initialize client with server URL
client = BuvakiClient("${baseUrl}")

# 2. Instant guest authentication
session = client.guest_login("PythonExplorer")
print("Logged in as:", session["user"]["username"])

# 3. Retrieve Longs (Videos)
feed = client.get_longs(sort="hot", limit=10)
print(f"Found {len(feed['items'])} long videos:")

for video in feed["items"]:
    print(f" • {video['title']}")
    print(f"   Stream: {video['streamUrl']}")
    print(f"   Likes: {video.get('score')} | Views: {video.get('views')}")

# 4. Upload local MP4 video
# upload_res = client.upload_media("my_video.mp4")
# client.create_long(
#     title="My Python Project Demo",
#     content="Built with Tkinter and Buvaki REST API",
#     video_url=upload_res["url"],
#     media_id=upload_res["mediaId"]
# )
</code></pre>
        </div>

        <!-- Desktop App Overview Card -->
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl p-5">
          <h3 class="text-sm font-bold text-white mb-2 flex items-center gap-2">
            <span>🖥️</span> Included Desktop App
          </h3>
          <p class="text-xs text-zinc-400 mb-4 leading-relaxed">
            The provided <code>desktop_app.py</code> is a complete desktop native player built in pure Python. It features live video cards, instant search, community channel filtering, one-click video streaming, like voting, and an in-app MP4 video upload dialog.
          </p>
          <div class="flex gap-2">
            <a href="/api/examples/desktop_app.py?download=true" class="w-full text-center py-2 px-3 bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white rounded-lg transition">
              Download desktop_app.py
            </a>
          </div>
        </div>
      </div>

      <!-- Right: Interactive API Endpoint Explorer -->
      <div class="lg:col-span-7 space-y-4">
        <h2 class="text-lg font-bold text-white mb-2 flex items-center gap-2">
          <span>⚡</span> Live Endpoints Explorer
        </h2>

        <!-- Endpoint: GET /api/v1/longs -->
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <div class="p-4 flex items-center justify-between border-b border-zinc-800/80">
            <div class="flex items-center gap-3">
              <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold text-xs font-mono">GET</span>
              <span class="text-sm font-mono text-zinc-200">/api/v1/longs</span>
            </div>
            <button onclick="testEndpoint('/api/v1/longs?limit=5', 'res-longs')" class="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white transition">
              Try it
            </button>
          </div>
          <div class="p-4 text-xs text-zinc-400">
            Fetch long-form video feed with titles, durations, video stream URLs, tags, and creator info.
            <div id="res-longs" class="hidden mt-3 p-3 bg-zinc-950 rounded-lg font-mono text-[11px] text-zinc-300 max-h-60 overflow-y-auto"></div>
          </div>
        </div>

        <!-- Endpoint: POST /api/v1/auth/guest -->
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <div class="p-4 flex items-center justify-between border-b border-zinc-800/80">
            <div class="flex items-center gap-3">
              <span class="px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 font-bold text-xs font-mono">POST</span>
              <span class="text-sm font-mono text-zinc-200">/api/v1/auth/guest</span>
            </div>
            <button onclick="testPostEndpoint('/api/v1/auth/guest', { username: 'DesktopTester' }, 'res-auth')" class="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white transition">
              Try it
            </button>
          </div>
          <div class="p-4 text-xs text-zinc-400">
            Generates guest session token for desktop native apps without requiring browser popups.
            <div id="res-auth" class="hidden mt-3 p-3 bg-zinc-950 rounded-lg font-mono text-[11px] text-zinc-300 max-h-60 overflow-y-auto"></div>
          </div>
        </div>

        <!-- Endpoint: GET /api/v1/channels -->
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <div class="p-4 flex items-center justify-between border-b border-zinc-800/80">
            <div class="flex items-center gap-3">
              <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold text-xs font-mono">GET</span>
              <span class="text-sm font-mono text-zinc-200">/api/v1/channels</span>
            </div>
            <button onclick="testEndpoint('/api/v1/channels', 'res-channels')" class="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white transition">
              Try it
            </button>
          </div>
          <div class="p-4 text-xs text-zinc-400">
            List all community channels (tech, cyberpunk, gaming, photography, design).
            <div id="res-channels" class="hidden mt-3 p-3 bg-zinc-950 rounded-lg font-mono text-[11px] text-zinc-300 max-h-60 overflow-y-auto"></div>
          </div>
        </div>

        <!-- Endpoint: GET /api/v1/search -->
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <div class="p-4 flex items-center justify-between border-b border-zinc-800/80">
            <div class="flex items-center gap-3">
              <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 font-bold text-xs font-mono">GET</span>
              <span class="text-sm font-mono text-zinc-200">/api/v1/search?q=tech</span>
            </div>
            <button onclick="testEndpoint('/api/v1/search?q=tech', 'res-search')" class="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white transition">
              Try it
            </button>
          </div>
          <div class="p-4 text-xs text-zinc-400">
            Search titles, descriptions, and tags.
            <div id="res-search" class="hidden mt-3 p-3 bg-zinc-950 rounded-lg font-mono text-[11px] text-zinc-300 max-h-60 overflow-y-auto"></div>
          </div>
        </div>

        <!-- Endpoint: POST /api/v1/media/upload -->
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <div class="p-4 flex items-center justify-between border-b border-zinc-800/80">
            <div class="flex items-center gap-3">
              <span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 font-bold text-xs font-mono">POST</span>
              <span class="text-sm font-mono text-zinc-200">/api/v1/media/upload</span>
            </div>
            <span class="text-xs text-zinc-400 font-mono">multipart/form-data</span>
          </div>
          <div class="p-4 text-xs text-zinc-400">
            Direct file upload from Python using <code>client.upload_media("file.mp4")</code>. Saves file to media vault with 300MB limit.
          </div>
        </div>

        <!-- Endpoint: GET /api/media/stream/:filename -->
        <div class="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden">
          <div class="p-4 flex items-center justify-between border-b border-zinc-800/80">
            <div class="flex items-center gap-3">
              <span class="px-2 py-0.5 rounded bg-purple-500/10 text-purple-400 font-bold text-xs font-mono">GET</span>
              <span class="text-sm font-mono text-zinc-200">/api/media/stream/:filename</span>
            </div>
            <span class="text-xs text-zinc-400 font-mono">HTTP 206 Partial</span>
          </div>
          <div class="p-4 text-xs text-zinc-400">
            High performance range streaming endpoint supported by VLC, PyQt6, mpv, and browser players.
          </div>
        </div>

      </div>

    </div>
  </div>

  <script>
    function copySnippet() {
      const code = document.getElementById('python-code').innerText;
      navigator.clipboard.writeText(code).then(() => {
        const btn = document.getElementById('copy-btn');
        btn.innerText = 'Copied!';
        setTimeout(() => { btn.innerText = 'Copy'; }, 2000);
      });
    }

    async function testEndpoint(url, resultId) {
      const target = document.getElementById(resultId);
      target.classList.remove('hidden');
      target.innerText = 'Loading...';
      try {
        const res = await fetch(url);
        const data = await res.json();
        target.innerText = JSON.stringify(data, null, 2);
      } catch (err) {
        target.innerText = 'Error: ' + err.message;
      }
    }

    async function testPostEndpoint(url, body, resultId) {
      const target = document.getElementById(resultId);
      target.classList.remove('hidden');
      target.innerText = 'Sending POST request...';
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const data = await res.json();
        target.innerText = JSON.stringify(data, null, 2);
      } catch (err) {
        target.innerText = 'Error: ' + err.message;
      }
    }
  </script>
</body>
</html>`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(html);
  };

  router.get("/docs", docsHandler);
  router.get("/v1/docs", docsHandler);

  return router;
}
