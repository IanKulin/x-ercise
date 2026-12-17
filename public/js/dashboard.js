// Admin dashboard: import validation and delete confirmation.
document.addEventListener("DOMContentLoaded", () => {
  // Import: sanity-check the chosen file, then submit its form
  document
    .getElementById("import-file")
    .addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      try {
        const data = JSON.parse(await file.text());

        if (!data.name || !data.slug || !Array.isArray(data.exercises)) {
          alert(
            'Invalid JSON format. File must contain "name", "slug", and "exercises" array.',
          );
          e.target.value = "";
          return;
        }

        if (data.exercises.length === 0) {
          alert("Exercise set must contain at least one exercise.");
          e.target.value = "";
          return;
        }

        e.target.form.submit();
      } catch (err) {
        alert("Invalid JSON file: " + err.message);
        e.target.value = "";
      }
    });

  // Delete: intercept each delete form's submit and confirm in a dialog
  const deleteModal = document.getElementById("deleteModal");
  const deleteMessage = document.getElementById("deleteMessage");
  let pendingForm = null;

  document.querySelectorAll(".delete-form").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      pendingForm = form;
      deleteMessage.textContent = `Are you sure you want to delete "${form.dataset.setName}"? This action cannot be undone.`;
      deleteModal.showModal();
    });
  });

  document.getElementById("cancelDeleteBtn").addEventListener("click", () => {
    pendingForm = null;
    deleteModal.close();
  });

  document.getElementById("confirmDeleteBtn").addEventListener("click", () => {
    if (pendingForm) pendingForm.submit(); // submit() skips the submit event
    pendingForm = null;
    deleteModal.close();
  });

  // Backdrop click closes (ESC is built in)
  deleteModal.addEventListener("click", (e) => {
    if (e.target === deleteModal) {
      pendingForm = null;
      deleteModal.close();
    }
  });
});
