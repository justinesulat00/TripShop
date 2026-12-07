const productGrid = document.getElementById("product-grid");

if (productGrid) {
  fetch("/api/products")
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Unable to load products (${response.status}).`);
      }
      return response.json();
    })
    .then((products) => {
      productGrid.replaceChildren();

      products.forEach((product) => {
        const card = document.createElement("article");
        card.className = "card";

        const image = document.createElement("img");
        image.src = product.image;
        image.alt = product.name;

        const details = document.createElement("div");
        details.className = "check";

        const name = document.createElement("h3");
        name.textContent = product.name;

        const checkout = document.createElement("a");
        checkout.href = `product.html?id=${encodeURIComponent(product.id)}`;
        checkout.className = "checkout";
        checkout.textContent = "Check Out";

        details.append(name, checkout);
        card.append(image, details);
        productGrid.append(card);
      });
    })
    .catch((error) => {
      console.error("Error loading products:", error);
      productGrid.textContent = "Products could not be loaded. Please try again later.";
    });
}
