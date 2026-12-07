const CART_KEY = "cartItems";

function readCartItems() {
  const savedItems = localStorage.getItem(CART_KEY);

  if (savedItems !== null) {
    const items = JSON.parse(savedItems);
    if (!Array.isArray(items)) {
      throw new Error("Saved cart data is not a list.");
    }
    return items;
  }

  // Keep the single-item cart created by earlier versions of the page.
  const oldItem = localStorage.getItem("selectedProduct");
  if (!oldItem) {
    return [];
  }

  const items = [JSON.parse(oldItem)];
  localStorage.setItem(CART_KEY, JSON.stringify(items));
  localStorage.removeItem("selectedProduct");
  return items;
}

const productName = document.getElementById("prod-name");
const productPrice = document.getElementById("prod-price");
const productDescription = document.getElementById("prod-desc");
const productImage = document.getElementById("prod-image");
const productId = new URLSearchParams(window.location.search).get("id");
const addCartButton = document.getElementById("addCartBtn");
const orderButton = document.getElementById("orderBtn");
let currentProduct = null;

if (productName) {
  if (addCartButton) {
    addCartButton.disabled = true;
  }
  if (orderButton) {
    orderButton.disabled = true;
  }

  if (!productId) {
    productName.textContent = "Product Not Found";
  } else {
    fetch("/api/products")
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Unable to load products: ${response.status}`);
        }
        return response.json();
      })
      .then((products) => {
        const product = products.find((item) => item.id === productId);

        if (!product) {
          productName.textContent = "Product Not Found";
          return;
        }

        productName.textContent = product.name;
        productPrice.textContent = product.price;
        productDescription.textContent = product.desc;
        productImage.src = product.image;
        productImage.alt = product.name;
        currentProduct = product;
        if (addCartButton) {
          addCartButton.disabled = false;
        }
        if (orderButton) {
          orderButton.disabled = false;
        }
      })
      .catch((error) => console.error("Error loading product data:", error));
  }
}

if (addCartButton) {
  addCartButton.addEventListener("click", () => {
    try {
      if (!currentProduct) {
        return;
      }

      const items = readCartItems();
      items.push({
        id: currentProduct.id,
        title: currentProduct.name,
        price: currentProduct.price,
        image: currentProduct.image,
      });
      localStorage.setItem(CART_KEY, JSON.stringify(items));
      alert("Success! Item has been added to your cart.");
      window.location.href = "cart.html";
    } catch (error) {
      console.error("Error saving cart item:", error);
      alert("Unable to add this item to your cart. Please try again.");
    }
  });
}

if (orderButton) {
  orderButton.addEventListener("click", () => {
    if (!currentProduct) {
      alert("Please wait until the product details finish loading.");
      return;
    }

    const confirmed = window.confirm(
      `Confirm order for ${currentProduct.name} at ${currentProduct.price}?`,
    );
    if (!confirmed) {
      return;
    }

    alert(`Order confirmed for ${currentProduct.name}.`);
  });
}

const cartDisplay = document.getElementById("cart-display");

if (cartDisplay) {
  function renderCart() {
    try {
      const items = readCartItems();
      cartDisplay.replaceChildren();

      if (items.length === 0) {
        const emptyMessage = document.createElement("p");
        emptyMessage.textContent =
          "Your cart is empty. Go back to the product page and choose an item.";
        cartDisplay.append(emptyMessage);
        return;
      }

      items.forEach((product, index) => {
        const item = document.createElement("article");
        item.style.cssText =
          "display: flex; flex: 1 1 100%; gap: 1.5rem; align-items: center; flex-wrap: wrap; padding: 1.5rem 0; border-bottom: 1px solid #ddd;";

        const image = document.createElement("img");
        image.src = product.image;
        image.alt = product.title || "Selected product";
        image.style.cssText =
          "width: min(100%, 15rem); height: auto; flex: 0 1 15rem; border-radius: 15px; object-fit: cover;";

        const details = document.createElement("div");
        details.style.cssText = "text-align: left; flex: 1 1 16rem; min-width: 0;";

        const title = document.createElement("h3");
        title.textContent = product.title;
        title.style.cssText = "font-size: 1.6rem; margin-bottom: 1rem;";

        const price = document.createElement("p");
        price.textContent = product.price;
        price.style.cssText =
          "font-size: 1.8rem; font-weight: bold; color: #333; margin-bottom: 1rem;";

        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.textContent = "Remove";
        removeButton.addEventListener("click", () => {
          items.splice(index, 1);
          localStorage.setItem(CART_KEY, JSON.stringify(items));
          renderCart();
        });

        details.append(title, price, removeButton);
        item.append(image, details);
        cartDisplay.append(item);
      });

      const confirmButton = document.createElement("button");
      confirmButton.type = "button";
      confirmButton.textContent = "Confirm Order";
      confirmButton.style.cssText =
        "padding: 1rem clamp(1.5rem, 8vw, 3rem); border-radius: 25px; border: 1px solid #504f4f; font-weight: 800; cursor: pointer; background: #333; color: #fff;";
      confirmButton.addEventListener("click", async () => {
        confirmButton.disabled = true;
        try {
          const productsResponse = await fetch("/api/products");
          if (!productsResponse.ok) {
            throw new Error("Unable to validate your cart.");
          }
          const availableProducts = await productsResponse.json();
          const orderItems = items.map((cartItem) => {
            if (cartItem.id) {
              return { id: cartItem.id, quantity: 1 };
            }

            const matchingProduct = availableProducts.find(
              (availableProduct) =>
                availableProduct.name === cartItem.title &&
                availableProduct.price === cartItem.price,
            );
            if (!matchingProduct) {
              throw new Error(
                `Could not match "${cartItem.title}" to a product. Remove it and add it again.`,
              );
            }
            return { id: matchingProduct.id, quantity: 1 };
          });
          const response = await fetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: orderItems }),
          });
          const result = await response.json();
          if (!response.ok) {
            if (response.status === 401) {
              window.location.assign("/login.html?next=%2Fcart.html");
              return;
            }
            throw new Error(result.error || "Unable to place your order.");
          }

          localStorage.removeItem(CART_KEY);
          localStorage.removeItem("selectedProduct");
          alert(`Order #${result.orderId} placed successfully. Total: ${result.total}`);
          window.location.assign("/");
        } catch (error) {
          console.error("Error placing order:", error);
          alert(error.message);
          confirmButton.disabled = false;
        }
      });
      cartDisplay.append(confirmButton);
    } catch (error) {
      console.error("Error loading cart:", error);
      cartDisplay.textContent = "Unable to load your cart. Please refresh the page.";
    }
  }

  renderCart();
}
