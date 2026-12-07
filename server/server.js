const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { promisify } = require("node:util");
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const helmet = require("helmet");
const { pool, initializeDatabase } = require("./database");

const app = express();
const root = path.join(__dirname, "..");
const port = Number(process.env.PORT || 3000);
const production = process.env.NODE_ENV === "production";
const sessionSecret = process.env.SESSION_SECRET || "";
const sessionCookie = "tripshop.sid";
const sessionDurationMs = 7 * 24 * 60 * 60 * 1000;
const scrypt = promisify(crypto.scrypt);
const asyncHandler = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
const origin = new URL(
  process.env.APP_ORIGIN || `http://localhost:${port}`,
).origin;

if (
  sessionSecret.length < 32 ||
  sessionSecret.includes("replace-this-with-a-random")
) {
  throw new Error("SESSION_SECRET must contain at least 32 characters.");
}

if (production && !origin.startsWith("https://")) {
  throw new Error("APP_ORIGIN must use HTTPS in production.");
}

function formatPrice(cents) {
  const amount = cents / 100;
  const formatted = amount.toLocaleString("en-PH", {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `₱${formatted}`;
}

function publicProduct(product) {
  return {
    id: product.id,
    name: product.name,
    desc: product.description,
    price: formatPrice(product.price_cents),
    priceCents: product.price_cents,
    image: product.image,
    category: product.category,
  };
}

app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: false,
  }),
);
app.use(express.json({ limit: "32kb" }));
app.use(express.urlencoded({ extended: false, limit: "8kb" }));

function sessionHash(token) {
  return crypto
    .createHmac("sha256", sessionSecret)
    .update(token)
    .digest("hex");
}

function getCookie(req, name) {
  const cookieHeader = req.headers.cookie || "";
  const entry = cookieHeader
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

app.use(asyncHandler(async (req, res, next) => {
  const token = getCookie(req, sessionCookie);
  if (token) {
    const hash = sessionHash(token);
    const result = await pool.query(
      `SELECT users.id, users.username, users.email, users.role, sessions.expires_at
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = $1`,
      [hash],
    );
    const session = result.rows[0];

    if (session && Number(session.expires_at) > Date.now()) {
      req.user = {
        id: Number(session.id),
        username: session.username,
        email: session.email,
        role: session.role,
      };
      req.sessionHash = hash;
    } else if (session) {
      await pool.query("DELETE FROM sessions WHERE token_hash = $1", [hash]);
    }
  }
  next();
}));

function setSessionCookie(res, token) {
  const options = [
    `${sessionCookie}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(sessionDurationMs / 1000)}`,
  ];
  if (production) {
    options.push("Secure");
  }
  res.setHeader("Set-Cookie", options.join("; "));
}

function clearSessionCookie(res) {
  const options = [
    `${sessionCookie}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (production) {
    options.push("Secure");
  }
  res.setHeader("Set-Cookie", options.join("; "));
}

async function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)",
    [sessionHash(token), userId, Date.now() + sessionDurationMs],
  );
  setSessionCookie(res, token);
}

function requireSameOrigin(req, res, next) {
  if (req.get("origin") !== origin) {
    return res.status(403).json({ error: "Request origin is not allowed." });
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Please sign in first." });
  }
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: "Please sign in first." });
    }
    if (req.user.role !== role) {
      return res.status(403).json({ error: "You do not have permission." });
    }
    next();
  };
}

function requirePageRole(role) {
  return (req, res, next) => {
    if (!req.user) {
      return res.redirect(`/login.html?next=${encodeURIComponent(req.originalUrl)}`);
    }
    if (req.user.role !== role) {
      return res.status(403).send("You do not have permission to view this page.");
    }
    next();
  };
}

app.use("/api", (req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    return requireSameOrigin(req, res, next);
  }
  next();
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many attempts. Please wait and try again." },
});

function validateCredentials(username, email, password) {
  if (
    typeof username !== "string" ||
    !/^[a-zA-Z0-9_]{3,32}$/.test(username)
  ) {
    return "Username must be 3–32 letters, numbers, or underscores.";
  }
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return "Enter a valid email address.";
  }
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 128
  ) {
    return "Password must be 12–128 characters.";
  }
  return null;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  const [algorithm, salt, expectedHex] = storedHash.split("$");
  if (algorithm !== "scrypt" || !salt || !expectedHex) {
    return false;
  }
  const expected = Buffer.from(expectedHex, "hex");
  const actual = await scrypt(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

app.get("/api/auth/me", (req, res) => {
  if (!req.user) {
    return res.status(401).json({ error: "Please sign in first." });
  }
  res.json({ user: req.user });
});

app.post("/api/auth/register", authLimiter, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body.password;
  const validationError = validateCredentials(username, email, password);
  if (validationError) {
    return res.status(400).json({ error: validationError });
  }

  const passwordHash = await hashPassword(password);
  try {
    const result = await pool.query(
      `INSERT INTO users (username, email, password_hash, role)
       VALUES ($1, $2, $3, 'client') RETURNING id`,
      [username, email, passwordHash],
    );
    const userId = Number(result.rows[0].id);
    await createSession(userId, res);
    res.status(201).json({
      user: { id: userId, username, email, role: "client" },
      redirect: "/Client/",
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "Username or email is already in use." });
    }
    throw error;
  }
}));

app.post("/api/auth/login", authLimiter, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const identifier =
    typeof body.username === "string" ? body.username.trim() : "";
  const password = body.password;
  if (!identifier || typeof password !== "string" || password.length > 128) {
    return res.status(400).json({ error: "Enter your username and password." });
  }

  const result = await pool.query(
    `SELECT id, username, email, role, password_hash
     FROM users
     WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)`,
    [identifier, identifier.toLowerCase()],
  );
  const user = result.rows[0];
  const valid = await verifyPassword(
    password,
    user
      ? user.password_hash
      : "scrypt$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
  );
  if (!user || !valid) {
    return res.status(401).json({ error: "Incorrect username or password." });
  }

  if (req.sessionHash) {
    await pool.query("DELETE FROM sessions WHERE token_hash = $1", [req.sessionHash]);
  }
  await createSession(Number(user.id), res);
  res.json({
    user: {
      id: Number(user.id),
      username: user.username,
      email: user.email,
      role: user.role,
    },
    redirect:
      user.role === "admin"
        ? "/Admin/"
        : typeof body.next === "string" &&
            /^\/(?:cart\.html|Client\/?)$/.test(body.next)
          ? body.next
          : "/Client/",
  });
}));

app.post("/api/auth/logout", asyncHandler(async (req, res) => {
  if (req.sessionHash) {
    await pool.query("DELETE FROM sessions WHERE token_hash = $1", [req.sessionHash]);
  }
  clearSessionCookie(res);
  if (req.is("application/json")) {
    return res.json({ success: true });
  }
  res.redirect("/login.html");
}));

app.get("/api/products", asyncHandler(async (req, res) => {
  const result = await pool.query("SELECT * FROM products ORDER BY id");
  const products = result.rows.map(publicProduct);
  res.json(products);
}));

function validateProduct(body) {
  body = body || {};
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description =
    typeof body.desc === "string" ? body.desc.trim() : "";
  const image = typeof body.image === "string" ? body.image.trim() : "";
  const category =
    typeof body.category === "string" ? body.category.trim() : "";
  const price = Number(body.price);

  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    return { error: "Product ID must contain only letters, numbers, _ or -." };
  }
  if (!name || name.length > 120 || description.length > 3000) {
    return { error: "Enter a product name and a description under 3000 characters." };
  }
  if (!Number.isFinite(price) || price < 0 || price > 1000000) {
    return { error: "Product price must be between 0 and 1,000,000." };
  }
  if (
    !/^scr\/[a-zA-Z0-9 _().-]+\.(?:avif|png|jpe?g|webp)$/i.test(image)
  ) {
    return { error: "Choose an image path under scr/." };
  }
  if (!fs.existsSync(path.join(root, image))) {
    return { error: "The selected image file does not exist." };
  }
  if (category.length > 80) {
    return { error: "Category must be 80 characters or fewer." };
  }
  return {
    product: {
      id,
      name,
      description,
      price_cents: Math.round(price * 100),
      image,
      category,
    },
  };
}

app.post("/api/admin/products", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const result = validateProduct(req.body);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  const product = result.product;
  try {
    await pool.query(
      `INSERT INTO products (id, name, description, price_cents, image, category)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        product.id,
        product.name,
        product.description,
        product.price_cents,
        product.image,
        product.category,
      ],
    );
    res.status(201).json({ product: publicProduct(product) });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ error: "A product with that ID already exists." });
    }
    throw error;
  }
}));

app.put("/api/admin/products/:id", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const result = validateProduct({ ...req.body, id: req.params.id });
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  const product = result.product;
  const update = await pool.query(
    `UPDATE products
     SET name = $1, description = $2, price_cents = $3, image = $4, category = $5
     WHERE id = $6`,
    [
      product.name,
      product.description,
      product.price_cents,
      product.image,
      product.category,
      product.id,
    ],
  );
  if (update.rowCount === 0) {
    return res.status(404).json({ error: "Product not found." });
  }
  res.json({ product: publicProduct(product) });
}));

app.delete(
  "/api/admin/products/:id",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const result = await pool.query("DELETE FROM products WHERE id = $1", [req.params.id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Product not found." });
    }
    res.status(204).end();
  }),
);

app.get("/api/admin/users", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT id, username, email, role, created_at AS "createdAt"
     FROM users ORDER BY id`,
  );
  const users = result.rows.map((user) => ({ ...user, id: Number(user.id) }));
  res.json(users);
}));

app.get("/api/admin/orders", requireAuth, requireRole("admin"), asyncHandler(async (req, res) => {
  const orderResult = await pool.query(
    `SELECT orders.id, orders.user_id AS "userId", users.username,
            orders.total_cents AS "totalCents", orders.status,
            orders.created_at AS "createdAt"
     FROM orders JOIN users ON users.id = orders.user_id
     ORDER BY orders.id DESC`,
  );
  const orders = orderResult.rows;
  const itemResult = orders.length
    ? await pool.query(
      `SELECT order_id AS "orderId", product_id AS id, product_name AS name,
              quantity, unit_price_cents AS "unitPriceCents"
       FROM order_items WHERE order_id = ANY($1::bigint[])`,
      [orders.map((order) => String(order.id))],
    )
    : { rows: [] };
  const itemsByOrder = new Map();
  for (const item of itemResult.rows) {
    const key = String(item.orderId);
    const items = itemsByOrder.get(key) || [];
    items.push(item);
    itemsByOrder.set(key, items);
  }
  res.json(orders.map((order) => ({
      ...order,
      id: Number(order.id),
      userId: Number(order.userId),
      totalCents: Number(order.totalCents),
      total: formatPrice(Number(order.totalCents)),
      items: (itemsByOrder.get(String(order.id)) || []).map((item) => ({
        ...item,
        unitPriceCents: Number(item.unitPriceCents),
        unitPrice: formatPrice(Number(item.unitPriceCents)),
      })),
    })));
}));

app.post("/api/orders", requireAuth, requireRole("client"), asyncHandler(async (req, res) => {
  const requestedItems = req.body && req.body.items;
  if (!Array.isArray(requestedItems) || requestedItems.length < 1 || requestedItems.length > 50) {
    return res.status(400).json({ error: "An order must contain 1–50 products." });
  }

  for (const requested of requestedItems) {
    if (
      !requested ||
      typeof requested.id !== "string" ||
      !Number.isInteger(requested.quantity) ||
      requested.quantity < 1 ||
      requested.quantity > 99
    ) {
      return res.status(400).json({ error: "One or more order items are invalid." });
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const productResult = await client.query(
      "SELECT * FROM products WHERE id = ANY($1::text[]) FOR SHARE",
      [requestedItems.map((item) => item.id)],
    );
    const productsById = new Map(
      productResult.rows.map((product) => [product.id, product]),
    );
    const items = requestedItems.map((requested) => ({
      product: productsById.get(requested.id),
      quantity: requested.quantity,
    }));
    if (items.some((item) => !item.product)) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: "A product in your cart is no longer available.",
      });
    }

    const totalCents = items.reduce(
      (total, item) => total + Number(item.product.price_cents) * item.quantity,
      0,
    );
    const orderResult = await client.query(
      "INSERT INTO orders (user_id, total_cents) VALUES ($1, $2) RETURNING id",
      [req.user.id, totalCents],
    );
    const orderId = Number(orderResult.rows[0].id);
    for (const item of items) {
      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, product_name, quantity, unit_price_cents)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          orderId,
          item.product.id,
          item.product.name,
          item.quantity,
          item.product.price_cents,
        ],
      );
    }
    await client.query("COMMIT");
    res.status(201).json({ orderId, total: formatPrice(totalCents) });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Unable to roll back order transaction:", rollbackError);
    }
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/login.html", (req, res) => {
  res.sendFile(path.join(root, "login.html"));
});

app.get(["/Register.html", "/register.html"], (req, res) => {
  res.sendFile(path.join(root, "Register.html"));
});

app.get("/cart.html", requirePageRole("client"), (req, res) => {
  res.sendFile(path.join(root, "cart.html"));
});

app.use("/Admin", requirePageRole("admin"));
app.get(["/Admin", "/Admin/"], (req, res) => {
  res.sendFile(path.join(root, "Admin", "index.html"));
});

app.use("/Client", requirePageRole("client"));
app.get(["/Client", "/Client/"], (req, res) => {
  res.sendFile(path.join(root, "Client", "index.html"));
});

app.use((req, res, next) => {
  let requestedPath;
  try {
    requestedPath = decodeURIComponent(req.path).toLowerCase();
  } catch {
    return res.sendStatus(400);
  }
  const pathSegments = requestedPath.split("/").filter(Boolean);
  const privateFiles = new Set([
    "data",
    "node_modules",
    "server",
    ".env",
    "dockerfile",
    "docker-compose.yml",
    "package.json",
    "package-lock.json",
  ]);
  if (
    pathSegments.some((segment) => privateFiles.has(segment)) ||
    /\.(?:sqlite(?:-(?:shm|wal))?|db)$/.test(requestedPath)
  ) {
    return res.sendStatus(404);
  }
  next();
});

app.use(express.static(root, { dotfiles: "ignore", index: false }));
app.get("/", (req, res) => {
  res.sendFile(path.join(root, "index.html"));
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) {
    return next(error);
  }
  const status =
    Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
  res.status(status).json({
    error:
      status < 500
        ? error.message
        : "An unexpected server error occurred.",
  });
});

async function cleanupSessions() {
  await pool.query("DELETE FROM sessions WHERE expires_at <= $1", [Date.now()]);
}

async function start() {
  await initializeDatabase();
  await cleanupSessions();
  const cleanupTimer = setInterval(() => {
    cleanupSessions().catch((error) => {
      console.error("Unable to clean up expired sessions:", error);
    });
  }, 60 * 60 * 1000);
  cleanupTimer.unref();

  app.listen(port, () => {
    console.log(`TripShop is listening at ${origin}`);
  });
}

start().catch((error) => {
  console.error(`Unable to start server: ${error.message}`);
  pool.end().catch((closeError) => {
    console.error("Unable to close Supabase connection pool:", closeError);
  });
  process.exitCode = 1;
});
