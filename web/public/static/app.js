const sidebar = document.getElementById("sidebar");
const backdrop = document.getElementById("backdrop");
const setSidebar = (open) => {
  sidebar.classList.toggle("open", open);
  backdrop.classList.toggle("open", open);
};
document.getElementById("sidebar-open").addEventListener("click", () => setSidebar(true));
document.getElementById("sidebar-close").addEventListener("click", () => setSidebar(false));
backdrop.addEventListener("click", () => setSidebar(false));
document.addEventListener("keydown", (e) => e.key === "Escape" && setSidebar(false));

document.getElementById("theme").addEventListener("change", (e) => {
  const theme = e.target.value;
  document.cookie = `theme=${theme}; Path=/; SameSite=Lax; Max-Age=${theme === "system" ? 0 : 31536000}`;
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
});

// Conference and division buttons: tick the whole group, or untick it if it is already ticked.
document.querySelectorAll("[data-teams]").forEach((button) =>
  button.addEventListener("click", () => {
    const teams = button.dataset.teams.split(" ");
    const boxes = [...button.form.querySelectorAll('input[name="team"]')].filter((box) => teams.includes(box.value));
    const check = !boxes.every((box) => box.checked);
    boxes.forEach((box) => (box.checked = check));
  }),
);

// Filters apply on change; the team checkboxes wait for their Apply button.
document.querySelector("form.table-filters")?.addEventListener("change", (e) => {
  if (e.target.name !== "team") e.target.form.requestSubmit();
});
