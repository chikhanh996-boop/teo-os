"use strict";
// Chạy trước khi vẽ trang để không nháy sai màu. "auto" = theo máy.
function applyTheme(mode = localStorage.getItem("teo-theme") || "auto") {
  const dark = mode === "dark" || (mode === "auto" && matchMedia("(prefers-color-scheme:dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
applyTheme();
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => applyTheme());
