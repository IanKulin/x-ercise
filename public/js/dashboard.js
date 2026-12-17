    // Handle import file selection
    document.getElementById('import-file').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            const text = await file.text();
            const data = JSON.parse(text);

            // Basic validation
            if (!data.name || !data.slug || !Array.isArray(data.exercises)) {
                alert('Invalid JSON format. File must contain "name", "slug", and "exercises" array.');
                e.target.value = '';
                return;
            }

            if (data.exercises.length === 0) {
                alert('Exercise set must contain at least one exercise.');
                e.target.value = '';
                return;
            }

            // Submit form
            e.target.form.submit();
        } catch (err) {
            alert('Invalid JSON file: ' + err.message);
            e.target.value = '';
        }
    });

    // Delete modal handling
    const deleteModal = document.getElementById('deleteModal');
    const deleteMessage = document.getElementById('deleteMessage');
    const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');
    const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
    let deleteSetId = null;

    // Handle delete button clicks
    document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            deleteSetId = btn.dataset.setId;
            deleteMessage.textContent =
                `Are you sure you want to delete "${btn.dataset.setName}"? This action cannot be undone.`;
            deleteModal.showModal();
        });
    });

    // Handle cancel
    cancelDeleteBtn.addEventListener('click', () => {
        deleteSetId = null;
        deleteModal.close();
    });

    // Handle confirm delete
    confirmDeleteBtn.addEventListener('click', async () => {
        if (!deleteSetId) return;

        try {
            const response = await fetch(`/admin/sets/${deleteSetId}`, {
                method: 'DELETE',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                }
            });

            if (response.ok) {
                window.location.reload();
            } else {
                const data = await response.json();
                alert('Error deleting set: ' + (data.error || 'Unknown error'));
            }
        } catch (error) {
            alert('Error deleting set: ' + error.message);
        }

        deleteSetId = null;
        deleteModal.close();
    });

    // Close modal on ESC key (built-in) or backdrop click
    deleteModal.addEventListener('click', (e) => {
        if (e.target === deleteModal) {
            deleteSetId = null;
            deleteModal.close();
        }
    });
