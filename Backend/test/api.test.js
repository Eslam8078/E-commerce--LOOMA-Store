// API tests for the LOOMA storefront backend.
//
// They run the real Express app against a real (in-memory) MongoDB replica
// set, so the routes, Mongoose middleware, JWT handling and the transaction
// in order creation all execute exactly as they do in production.
//
//   npm test
//
// Requires no external database and no network: mongodb-memory-server starts
// a throwaway mongod for the run.

process.env.NODE_ENV = "test";
process.env.SECRET_KEY = "test-secret-key-for-the-suite";
process.env.JWT_EXPIRES_IN = "1h";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

const app = require("../app");
const User = require("../models/user.model");
const Product = require("../models/product.model");
const Category = require("../models/category.model");
const SubCategory = require("../models/subCategory.model");
const Cart = require("../models/cart.model");
const Order = require("../models/order.model");

let mongo;
let server;
let base;

before(async () => {
  mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await mongoose.connect(mongo.getUri(), { dbName: "looma-test" });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  catalog = null;
  productCounter = 0;
  const collections = await mongoose.connection.db.collections();
  for (const collection of collections) {
    await collection.deleteMany({});
  }
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

async function call(method, path, { body, token } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const customer = {
  name: "Sara Hassan",
  email: "sara@example.com",
  password: "password123",
  gender: "female",
  DOB: "1999-04-12",
  mobilePhone: "01012345678",
  nationalId: "29904121234567",
};

async function registerCustomer(overrides = {}) {
  const payload = { ...customer, ...overrides };
  const res = await call("POST", "/api/auth/register", { body: payload });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.data.token, user: res.body.data.user, password: payload.password };
}

async function makeAdmin() {
  const admin = await User.create({
    name: "Store Admin",
    email: "admin@example.com",
    password: "adminpass123",
    gender: "male",
    DOB: new Date("1990-01-01"),
    role: "admin",
  });
  const token = jwt.sign(
    { id: admin._id, role: admin.role, name: admin.name },
    process.env.SECRET_KEY,
    { expiresIn: "1h" }
  );
  return { admin, token };
}

let productCounter = 0;
let catalog = null;

// The public product list only shows products whose category is active, so
// every product needs a real category and sub-category behind it.
async function ensureCatalog() {
  if (!catalog) {
    const category = await Category.create({ name: "Clothing", slug: "clothing" });
    const subCategory = await SubCategory.create({
      name: "Jackets",
      slug: "jackets",
      categoryId: category._id,
    });
    catalog = { category, subCategory };
  }
  return catalog;
}

async function makeProduct(overrides = {}) {
  const { category, subCategory } = await ensureCatalog();
  productCounter += 1;
  return Product.create({
    name: `Test Jacket ${productCounter}`,
    description: "A warm jacket for the winter season",
    price: 100,
    images: ["jacket.jpg"],
    categoryId: category._id,
    subCategoryId: subCategory._id,
    slug: `test-jacket-${productCounter}`,
    stockQuantity: 10,
    ...overrides,
  });
}

async function addAddress(token, overrides = {}) {
  const res = await call("POST", "/api/users/me/addresses", {
    token,
    body: { label: "Home", street: "12 Nile Street", governorate: "Cairo", city: "Nasr City", ...overrides },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const addresses = res.body.data;
  assert.ok(Array.isArray(addresses) && addresses.length > 0, "address list returned");
  return addresses[addresses.length - 1];
}

// ---------------------------------------------------------------------------
// registration
// ---------------------------------------------------------------------------

test("register creates a customer and returns a usable token, never the password", async () => {
  const res = await call("POST", "/api/auth/register", { body: customer });

  assert.equal(res.status, 201);
  assert.ok(res.body.data.token);
  assert.equal(res.body.data.user.email, "sara@example.com");
  assert.equal(res.body.data.user.role, "customer");
  assert.equal(res.body.data.user.password, undefined);

  const stored = await User.findOne({ email: "sara@example.com" }).select("+password");
  assert.notEqual(stored.password, customer.password, "password must not be stored in plain text");
  assert.match(stored.password, /^\$2[aby]\$/, "password must be a bcrypt hash");

  const me = await call("GET", "/api/users/me", { token: res.body.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.data.email, "sara@example.com");
});

test("register normalises the email so a differently-cased login still works", async () => {
  await registerCustomer({ email: "  SARA@Example.COM " });

  const stored = await User.findOne({});
  assert.equal(stored.email, "sara@example.com");

  const login = await call("POST", "/api/auth/login", {
    body: { email: "sara@example.com", password: customer.password },
  });
  assert.equal(login.status, 200);
  assert.ok(login.body.data.token);
});

test("register rejects an incomplete or invalid body with 400", async () => {
  const cases = [
    { ...customer, name: "" },
    { ...customer, email: "" },
    { ...customer, password: "" },
    { ...customer, gender: "other" },
    { ...customer, mobilePhone: "12345" },
    { ...customer, nationalId: "123" },
    { ...customer, DOB: "2999-01-01" },
  ];

  for (const body of cases) {
    const res = await call("POST", "/api/auth/register", { body });
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
  }

  assert.equal(await User.countDocuments(), 0);
});

test("register rejects a second account on the same email with 409", async () => {
  await registerCustomer();

  const again = await call("POST", "/api/auth/register", { body: customer });
  assert.equal(again.status, 409);
  assert.equal(await User.countDocuments(), 1);
});

// ---------------------------------------------------------------------------
// login and tokens
// ---------------------------------------------------------------------------

test("login succeeds with the right password and fails the same way for both wrong inputs", async () => {
  await registerCustomer();

  const ok = await call("POST", "/api/auth/login", {
    body: { email: "sara@example.com", password: customer.password },
  });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.data.token);

  const wrongPassword = await call("POST", "/api/auth/login", {
    body: { email: "sara@example.com", password: "not-the-password" },
  });
  const unknownEmail = await call("POST", "/api/auth/login", {
    body: { email: "nobody@example.com", password: customer.password },
  });

  assert.equal(wrongPassword.status, 401);
  assert.equal(unknownEmail.status, 401);
  assert.equal(
    wrongPassword.body.message,
    unknownEmail.body.message,
    "the message must not reveal whether the email exists"
  );
});

test("protected routes reject a missing or malformed token", async () => {
  const none = await call("GET", "/api/users/me");
  assert.equal(none.status, 401);

  const garbage = await call("GET", "/api/users/me", { token: "not-a-jwt" });
  assert.equal(garbage.status, 401);
});

test("a token signed with the wrong secret is rejected", async () => {
  const { user } = await registerCustomer();
  const forged = jwt.sign({ id: user._id, role: "admin" }, "some-other-secret", { expiresIn: "1h" });

  const res = await call("GET", "/api/users/me", { token: forged });
  assert.equal(res.status, 401);
});

test("a blocked account is refused with 403 and a deleted account with 401", async () => {
  const { token, user } = await registerCustomer();

  await User.updateOne({ _id: user._id }, { isBlocked: true });
  const blocked = await call("GET", "/api/users/me", { token });
  assert.equal(blocked.status, 403);

  await User.updateOne({ _id: user._id }, { isBlocked: false, isDeleted: true });
  const deleted = await call("GET", "/api/users/me", { token });
  assert.equal(deleted.status, 401);
});

test("customers cannot reach admin-only routes", async () => {
  const { token } = await registerCustomer();
  const { token: adminToken } = await makeAdmin();

  assert.equal((await call("GET", "/api/users", { token })).status, 403);
  assert.equal((await call("GET", "/api/orders", { token })).status, 403);
  assert.equal((await call("GET", "/api/users", { token: adminToken })).status, 200);
});

// ---------------------------------------------------------------------------
// products
// ---------------------------------------------------------------------------

test("the product list is public and paginated", async () => {
  await makeProduct();
  await makeProduct();

  const res = await call("GET", "/api/products");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 2);
  assert.equal(res.body.pagination.total, 2);
});

test("a single product can be fetched by slug and an unknown slug is a 404", async () => {
  const product = await makeProduct({ slug: "winter-jacket" });

  const found = await call("GET", "/api/products/slug/winter-jacket");
  assert.equal(found.status, 200);
  assert.equal(found.body.data._id, String(product._id));

  const missing = await call("GET", "/api/products/slug/does-not-exist");
  assert.equal(missing.status, 404);
});

test("a malformed product id is a clean 400, not a 500", async () => {
  const res = await call("GET", "/api/products/not-an-object-id");
  assert.equal(res.status, 400);
});

test("inactive products disappear from the public list", async () => {
  await makeProduct({ isActive: false });
  await makeProduct();

  const res = await call("GET", "/api/products");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
});

test("a product under an inactive category is hidden even though it is active", async () => {
  const hidden = await Category.create({ name: "Archive", slug: "archive", isActive: false });
  const hiddenSub = await SubCategory.create({
    name: "Old jackets",
    slug: "old-jackets",
    categoryId: hidden._id,
  });

  await makeProduct({ categoryId: hidden._id, subCategoryId: hiddenSub._id });
  await makeProduct();

  const res = await call("GET", "/api/products");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
});

// ---------------------------------------------------------------------------
// cart
// ---------------------------------------------------------------------------

test("adding to the cart stores the price at the time of adding", async () => {
  const { token } = await registerCustomer();
  const product = await makeProduct({ price: 250 });

  const res = await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 2 } });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.items.length, 1);
  assert.equal(res.body.data.items[0].quantity, 2);
  assert.equal(res.body.data.items[0].priceAtOrder, 250);
  assert.equal(res.body.data.totalPrice, 500);
});

test("adding the same product twice merges into one line", async () => {
  const { token } = await registerCustomer();
  const product = await makeProduct({ price: 100 });

  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 1 } });
  const res = await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 2 } });

  assert.equal(res.body.data.items.length, 1);
  assert.equal(res.body.data.items[0].quantity, 3);
  assert.equal(res.body.data.totalPrice, 300);
});

test("the cart refuses more units than are in stock", async () => {
  const { token } = await registerCustomer();
  const product = await makeProduct({ stockQuantity: 2 });

  const tooMany = await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 3 } });
  assert.equal(tooMany.status, 400);

  const outOfStock = await makeProduct({ stockQuantity: 0 });
  const none = await call("POST", "/api/cart", { token, body: { productId: outOfStock._id } });
  assert.equal(none.status, 400);

  const badQuantity = await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 0 } });
  assert.equal(badQuantity.status, 400);
});

test("an inactive product cannot be added to the cart", async () => {
  const { token } = await registerCustomer();
  const product = await makeProduct({ isActive: false });

  const res = await call("POST", "/api/cart", { token, body: { productId: product._id } });
  assert.equal(res.status, 404);
});

test("a price change is flagged on the cart and can be accepted", async () => {
  const { token } = await registerCustomer();
  const product = await makeProduct({ price: 100 });
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 1 } });

  await Product.updateOne({ _id: product._id }, { price: 130 });

  const cart = await call("GET", "/api/cart", { token });
  assert.equal(cart.body.data.items[0].isPriceChanged, true);
  assert.equal(cart.body.data.items[0].currentPrice, 130);
  assert.equal(cart.body.data.items[0].priceAtOrder, 100);

  const accepted = await call("PATCH", `/api/cart/${product._id}/confirm-price`, { token });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.data.items[0].isPriceChanged, false);
  assert.equal(accepted.body.data.items[0].priceAtOrder, 130);
});

test("items can be updated, removed and cleared", async () => {
  const { token } = await registerCustomer();
  const first = await makeProduct();
  const second = await makeProduct();
  await call("POST", "/api/cart", { token, body: { productId: first._id, quantity: 1 } });
  await call("POST", "/api/cart", { token, body: { productId: second._id, quantity: 1 } });

  const updated = await call("PATCH", `/api/cart/${first._id}`, { token, body: { quantity: 4 } });
  assert.equal(updated.body.data.items.find((i) => String(i.productId._id) === String(first._id)).quantity, 4);

  const removed = await call("DELETE", `/api/cart/${second._id}`, { token });
  assert.equal(removed.body.data.items.length, 1);

  const cleared = await call("DELETE", "/api/cart/clear", { token });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.body.data.items.length, 0);
});

// ---------------------------------------------------------------------------
// orders
// ---------------------------------------------------------------------------

test("the quote needs an address and a non-empty cart", async () => {
  const { token } = await registerCustomer();

  const noAddress = await call("GET", "/api/orders/quote", { token });
  assert.equal(noAddress.status, 400);

  const address = await addAddress(token);
  const emptyCart = await call("GET", `/api/orders/quote?addressId=${address._id}`, { token });
  assert.equal(emptyCart.status, 400);
});

test("the quote adds the delivery fee for the selected city", async () => {
  const { token } = await registerCustomer();
  const address = await addAddress(token, { governorate: "Cairo", city: "Nasr City" });
  const product = await makeProduct({ price: 200 });
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 2 } });

  const quote = await call("GET", `/api/orders/quote?addressId=${address._id}`, { token });
  assert.equal(quote.status, 200);
  assert.equal(quote.body.data.subtotal, 400);
  assert.equal(quote.body.data.deliveryFee, 50);
  assert.equal(quote.body.data.totalPrice, 450);
});

test("placing an order needs a national ID and a mobile number on the account", async () => {
  const { token } = await registerCustomer({ nationalId: undefined, mobilePhone: undefined });
  const address = await addAddress(token);
  const product = await makeProduct();
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 1 } });

  const res = await call("POST", "/api/orders", { token, body: { addressId: address._id } });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /National ID|Mobile phone/);
  assert.equal(await Order.countDocuments(), 0);
});

test("a placed order takes the stock, clears the cart and keeps a status history", async () => {
  const { token } = await registerCustomer();
  const address = await addAddress(token);
  const product = await makeProduct({ price: 150, stockQuantity: 5 });
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 2 } });

  const res = await call("POST", "/api/orders", { token, body: { addressId: address._id } });
  assert.equal(res.status, 201, JSON.stringify(res.body));

  const order = await Order.findOne({});
  assert.equal(order.orderStatus, "pending");
  assert.equal(order.subtotal, 300);
  assert.equal(order.deliveryFee, 50);
  assert.equal(order.totalPrice, 350);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.statusHistory.length, 1);
  assert.equal(order.statusHistory[0].status, "pending");
  assert.match(order.orderNumber, /^\d+$/);

  const after = await Product.findById(product._id);
  assert.equal(after.stockQuantity, 3, "stock must be reserved by the order");

  const cart = await Cart.findOne({});
  assert.equal(cart.items.length, 0, "the cart is emptied once the order is placed");
});

test("an order is refused while a price change is still unresolved", async () => {
  const { token } = await registerCustomer();
  const address = await addAddress(token);
  const product = await makeProduct({ price: 100 });
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 1 } });

  await Product.updateOne({ _id: product._id }, { price: 180 });

  const res = await call("POST", "/api/orders", { token, body: { addressId: address._id } });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /price/i);
  assert.equal(await Order.countDocuments(), 0);
});

test("a customer cannot order from an address that does not belong to them", async () => {
  const { token } = await registerCustomer();
  const { token: otherToken } = await registerCustomer({
    email: "other@example.com",
    nationalId: "29904121234599",
  });
  const otherAddress = await addAddress(otherToken);
  const product = await makeProduct();
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 1 } });

  const res = await call("POST", "/api/orders", { token, body: { addressId: otherAddress._id } });
  assert.equal(res.status, 404);
  assert.equal(await Order.countDocuments(), 0);
});

test("cancelling an order puts the stock back and cannot be done twice", async () => {
  const { token } = await registerCustomer();
  const address = await addAddress(token);
  const product = await makeProduct({ price: 100, stockQuantity: 4 });
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 3 } });
  await call("POST", "/api/orders", { token, body: { addressId: address._id } });

  const order = await Order.findOne({});

  const cancel = await call("PATCH", `/api/orders/${order._id}/cancel`, { token });
  assert.equal(cancel.status, 200);

  const restored = await Product.findById(product._id);
  assert.equal(restored.stockQuantity, 4, "stock must come back when the order is cancelled");

  const again = await call("PATCH", `/api/orders/${order._id}/cancel`, { token });
  assert.equal(again.status, 400);
  const stillFour = await Product.findById(product._id);
  assert.equal(stillFour.stockQuantity, 4, "stock must not be restored twice");
});

test("a customer only sees their own orders", async () => {
  const { token } = await registerCustomer();
  const address = await addAddress(token);
  const product = await makeProduct();
  await call("POST", "/api/cart", { token, body: { productId: product._id, quantity: 1 } });
  await call("POST", "/api/orders", { token, body: { addressId: address._id } });

  const { token: otherToken } = await registerCustomer({
    email: "other@example.com",
    nationalId: "29904121234599",
  });

  const mine = await call("GET", "/api/orders/my-orders", { token });
  assert.equal(mine.status, 200);
  assert.equal(mine.body.data.length, 1);

  const theirs = await call("GET", "/api/orders/my-orders", { token: otherToken });
  assert.equal(theirs.status, 200);
  assert.equal(theirs.body.data.length, 0);
});
