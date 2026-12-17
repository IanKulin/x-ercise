// Admin set form: adds, removes and reorders exercise rows. The form itself
// is a normal multipart POST; field names are renumbered as exercises[i][...].

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Renumber labels, field names and move-button states after any change
function updateExercises() {
  const exercises = document.querySelectorAll(".exercise-item");
  exercises.forEach((exercise, index) => {
    exercise.querySelector(".exercise-number").textContent =
      `Exercise ${index + 1}`;
    exercise.querySelectorAll("[name^='exercises[']").forEach((field) => {
      field.name = field.name.replace(
        /^exercises\[[^\]]*\]/,
        `exercises[${index}]`,
      );
    });
    exercise.querySelector(".move-up").disabled = index === 0;
    exercise.querySelector(".move-down").disabled =
      index === exercises.length - 1;
  });
}

function addExercise() {
  const template = document.getElementById("exerciseTemplate");
  document
    .getElementById("exercisesList")
    .appendChild(template.content.cloneNode(true));
  updateExercises();
}

// Hide the preview if the image is missing
function handleImageError(img) {
  img.hidden = true;
}

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("setForm");
  if (!form) return;

  const exercisesList = document.getElementById("exercisesList");
  const addExerciseBtn = document.getElementById("addExerciseBtn");
  addExerciseBtn.hidden = false;
  addExerciseBtn.addEventListener("click", addExercise);

  exercisesList.addEventListener("click", (e) => {
    const item = e.target.closest(".exercise-item");
    if (!item) return;

    if (e.target.closest(".remove-exercise-btn")) {
      item.remove();
    } else if (e.target.closest(".move-up") && item.previousElementSibling) {
      exercisesList.insertBefore(item, item.previousElementSibling);
    } else if (e.target.closest(".move-down") && item.nextElementSibling) {
      exercisesList.insertBefore(item.nextElementSibling, item);
    } else {
      return;
    }
    updateExercises();
  });

  // Image error handling (error events don't bubble, so capture)
  document.addEventListener(
    "error",
    (e) => {
      if (e.target.matches?.(".exercise-preview-image")) {
        handleImageError(e.target);
      }
    },
    true,
  );

  // Auto-generate slug from name
  document.getElementById("name").addEventListener("input", (e) => {
    const slugInput = document.getElementById("slug");
    if (!slugInput.value || form.dataset.mode === "create") {
      slugInput.value = slugify(e.target.value);
    }
  });

  updateExercises();
});
