const adminStatus = document.getElementById("admin-status");
const productForm = document.getElementById("product-form");
const productIdInput = document.getElementById("product-id-input");
const productNameInput = document.getElementById("product-name");
const productPriceInput = document.getElementById("product-price");
const productImageInput = document.getElementById("product-image");
const productCategoryInput = document.getElementById("product-category");
const productDescriptionInput = document.getElementById("product-description");
const productSubmit = document.getElementById("product-submit");
const productCancel = document.getElementById("product-cancel");
let products = [];

async function apiRequest(url, options) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options && options.headers),
      ...(options && options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `Request failed (${response.status}).`);
  }
  return response.status === 204 ? null : response.json();
}

function showStatus(message, isError) {
  adminStatus.textContent = message;
  adminStatus.style.color = isError ? "#a00000" : "#176b2c";
}

function resetProductForm() {
  productForm.reset();
  productIdInput.disabled = false;
  document.getElementById("product-id").value = "";
  productSubmit.textContent = "Add product";
  productCancel.hidden = true;
}

function renderProducts() {
  const list = document.getElementById("product-list");
  list.replaceChildren();

  products.forEach((product) => {
    const row = document.createElement("article");
    row.className = "product";
    const title = document.createElement("h3");
    title.textContent = `${product.name} — ${product.price}`;
    const details = document.createElement("p");
    details.textContent = `ID: ${product.id} | ${product.category || "Uncategorized"}`;
    const actions = document.createElement("div");
    actions.className = "product-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => {
      document.getElementById("product-id").value = product.id;
      productIdInput.value = product.id;
      productIdInput.disabled = true;
      productNameInput.value = product.name;
      productPriceInput.value = (product.priceCents / 100).toFixed(2);
      productImageInput.value = product.image;
      productCategoryInput.value = product.category;
      productDescriptionInput.value = product.desc;
      productSubmit.textContent = "Save changes";
      productCancel.hidden = false;
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Delete";
    remove.addEventListener("click", async () => {
      if (!window.confirm(`Delete "${product.name}"?`)) {
        return;
      }
      try {
        await apiRequest(`/api/admin/products/${encodeURIComponent(product.id)}`, {
          method: "DELETE",
        });
        await loadProducts();
        showStatus("Product deleted.", false);
      } catch (error) {
        showStatus(error.message, true);
      }
    });
    actions.append(edit, remove);
    row.append(title, details, actions);
    list.append(row);
  });
}

async function loadProducts() {
  products = await apiRequest("/api/products");
  renderProducts();
}

async function loadUsers() {
  const users = await apiRequest("/api/admin/users");
  const list = document.getElementById("user-list");
  list.replaceChildren();
  users.forEach((user) => {
    const row = document.createElement("p");
    row.className = "user";
    row.textContent = `${user.username} (${user.email}) — ${user.role}`;
    list.append(row);
  });
}

async function loadOrders() {
  const orders = await apiRequest("/api/admin/orders");
  const list = document.getElementById("order-list");
  list.replaceChildren();
  if (orders.length === 0) {
    list.textContent = "No orders yet.";
    return;
  }
  orders.forEach((order) => {
    const row = document.createElement("article");
    row.className = "order";
    const heading = document.createElement("h3");
    heading.textContent = `Order #${order.id} — ${order.username} — ${order.total}`;
    const contents = document.createElement("p");
    contents.textContent = order.items
      .map((item) => `${item.name} × ${item.quantity} (${item.unitPrice} each)`)
      .join(", ");
    const status = document.createElement("p");
    status.textContent = `Status: ${order.status} | ${order.createdAt}`;
    row.append(heading, contents, status);
    list.append(row);
  });
}

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = document.getElementById("product-id").value || productIdInput.value.trim();
  const product = {
    id,
    name: productNameInput.value.trim(),
    price: Number(productPriceInput.value),
    image: productImageInput.value.trim(),
    category: productCategoryInput.value.trim(),
    desc: productDescriptionInput.value.trim(),
  };
  const editing = Boolean(document.getElementById("product-id").value);

  try {
    await apiRequest(
      editing
        ? `/api/admin/products/${encodeURIComponent(id)}`
        : "/api/admin/products",
      {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(product),
      },
    );
    resetProductForm();
    await loadProducts();
    showStatus(editing ? "Product updated." : "Product added.", false);
  } catch (error) {
    showStatus(error.message, true);
  }
});

productCancel.addEventListener("click", resetProductForm);

async function initializeAdmin() {
  try {
    const { user } = await apiRequest("/api/auth/me");
    document.getElementById("admin-name").textContent =
      `Signed in as ${user.username} (${user.role})`;
    await Promise.all([loadProducts(), loadUsers(), loadOrders()]);
  } catch (error) {
    showStatus(error.message, true);
  }
}

initializeAdmin();
