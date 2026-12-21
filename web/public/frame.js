document.getElementById('form').addEventListener('submit', (e) => {
  e.preventDefault();
  document.getElementById('status').textContent = `Saved: ${document.getElementById('note').value}`;
});
