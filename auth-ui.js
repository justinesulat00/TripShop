const authenticatedOnly = document.querySelectorAll("[data-authenticated-only]");

if (authenticatedOnly.length > 0) {
  fetch("/api/auth/me")
    .then((response) => {
      if (response.status === 401) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`Unable to verify sign-in (${response.status}).`);
      }
      return response.json();
    })
    .then((result) => {
      if (result && result.user && typeof result.user === "object") {
        authenticatedOnly.forEach((element) => {
          element.hidden = false;
        });
      }
    })
    .catch((error) => {
      console.error("Unable to verify sign-in:", error);
    });
}

const authForm = document.querySelector("[data-auth-form]");

if (authForm) {
  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorMessage = authForm.querySelector(".form-error");
    const submitButton = authForm.querySelector('button[type="submit"]');
    const formData = new FormData(authForm);
    const payload = Object.fromEntries(formData.entries());
    const next = new URLSearchParams(window.location.search).get("next");

    if (next) {
      payload.next = next;
    }

    errorMessage.textContent = "";
    submitButton.disabled = true;

    try {
      const response = await fetch(authForm.action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to sign in.");
      }

      window.location.assign(result.redirect);
    } catch (error) {
      errorMessage.textContent = error.message;
      submitButton.disabled = false;
    }
  });
}
