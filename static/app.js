"use strict";

const state = { books: [], filtered: [], visible: 12, view: "grid", editingIsbn: null, deletingIsbn: null, selectedIsbn: null };
const summaryCache = new Map();
const verifiedCoverCache = new Map();
const coverLookupQueue = [];
let activeCoverLookups = 0;
const MAX_COVER_LOOKUPS = 3;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const palette = ["#2a1b13", "#3a2518", "#4b2d1c", "#1e2830", "#51331f", "#272229", "#34261f"];

function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
}

function authorName(book) {
  return [book.author?.firstName, book.author?.lastName].filter(Boolean).join(" ") || "Unknown author";
}

function coverColor(book) {
  const seed = [...(book.title || book.isbn || "Book")].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return palette[seed % palette.length];
}

function shortTitle(title = "Untitled") {
  return title.length > 34 ? `${title.slice(0, 32)}…` : title;
}

function suppliedCover(book) {
  const value = String(book.coverPhoto || "").trim();
  // Only an explicitly supplied web URL is trusted. The source dataset contains
  // legacy relative filenames whose image files are not part of this project.
  return /^https?:\/\//i.test(value) ? value : "";
}

function coverMarkup(book, className = "cover") {
  const primary = suppliedCover(book);
  return `<div class="${className}" data-cover-isbn="${escapeHtml(book.isbn || "")}" style="--cover:${coverColor(book)}">
    <div class="cover-fallback"><small>${escapeHtml(book.category || "Book")}</small><strong>${escapeHtml(shortTitle(book.title))}</strong></div>
    ${primary ? `<img src="${escapeHtml(primary)}" alt="Cover of ${escapeHtml(book.title || "book")}" loading="lazy">` : ""}
  </div>`;
}

function activateCoverFallbacks(root = document) {
  $$(`.cover img, .details-cover img`, root).forEach(image => {
    image.addEventListener("error", () => {
      const container = image.closest(".cover, .details-cover");
      image.remove();
      const book = state.books.find(item => String(item.isbn) === container?.dataset.coverIsbn);
      if (container && book) hydrateVerifiedCover(container, book);
    }, { once: false });
  });
}

async function fetchVerifiedCover(book) {
  const isbn = String(book.isbn || "");
  if (!isbn) return "";
  const cacheKey = `${isbn}\u0000${String(book.title || "")}`;
  if (!verifiedCoverCache.has(cacheKey)) {
    verifiedCoverCache.set(cacheKey, api(`/book-cover/${encodeURIComponent(isbn)}`)
      .then(result => result.verified ? String(result.cover_url || "") : "")
      .catch(() => ""));
  }
  return verifiedCoverCache.get(cacheKey);
}

function runCoverQueue() {
  while (activeCoverLookups < MAX_COVER_LOOKUPS && coverLookupQueue.length) {
    const task = coverLookupQueue.shift();
    activeCoverLookups += 1;
    fetchVerifiedCover(task.book)
      .then(task.resolve)
      .finally(() => {
        activeCoverLookups -= 1;
        runCoverQueue();
      });
  }
}

function queueVerifiedCover(book) {
  return new Promise(resolve => {
    coverLookupQueue.push({ book, resolve });
    runCoverQueue();
  });
}

async function hydrateVerifiedCover(container, book) {
  if (container.dataset.coverLoading === "true") return;
  container.dataset.coverLoading = "true";
  const coverUrl = await queueVerifiedCover(book);
  container.dataset.coverLoading = "false";
  if (!coverUrl || !container.isConnected || container.querySelector("img")) return;
  const image = document.createElement("img");
  image.alt = `Cover of ${book.title || "book"}`;
  image.loading = "lazy";
  image.addEventListener("error", () => image.remove(), { once: true });
  image.src = coverUrl;
  container.append(image);
}

function hydrateVerifiedCovers(root = document) {
  $$(`.cover[data-cover-isbn], .details-cover[data-cover-isbn]`, root).forEach(container => {
    if (container.querySelector("img") || container.dataset.coverLoading === "true") return;
    const book = state.books.find(item => String(item.isbn) === container.dataset.coverIsbn);
    if (!book || suppliedCover(book)) return;
    hydrateVerifiedCover(container, book);
  });
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed with HTTP ${response.status}`);
  return payload;
}

async function loadBooks({ quiet = false } = {}) {
  if (!quiet) $("#result-summary").textContent = "Loading books from MongoDB…";
  try {
    state.books = await api("/books");
    $("#connection-status").className = "connection ok";
    $("#connection-status").innerHTML = "<i></i> API connected";
    updateCategoryOptions();
    updateStats();
    applyFilters(true);
  } catch (error) {
    $("#connection-status").className = "connection error";
    $("#connection-status").innerHTML = "<i></i> API unavailable";
    $("#result-summary").textContent = error.message;
    $("#book-list").innerHTML = `<div class="empty-state"><strong>Could not load the collection.</strong><span>${escapeHtml(error.message)}</span></div>`;
  }
}

function updateStats() {
  const categories = new Set(state.books.map(book => book.category).filter(Boolean));
  const publishers = new Set(state.books.map(book => book.publisher?.name).filter(Boolean));
  const years = state.books.map(book => book.year).filter(Number.isFinite).sort((a, b) => a - b);
  $("#hero-book-count").textContent = state.books.length;
  $("#hero-category-count").textContent = categories.size;
  $("#hero-publisher-count").textContent = publishers.size;
  $("#hero-year-range").textContent = years.length ? `${years[0]}–${years.at(-1)}` : "—";
}

function updateCategoryOptions() {
  const select = $("#category-filter");
  const selected = select.value;
  const categories = [...new Set(state.books.map(book => book.category).filter(Boolean))].sort();
  select.innerHTML = '<option value="">All categories</option>' + categories.map(category => `<option>${escapeHtml(category)}</option>`).join("");
  select.value = categories.includes(selected) ? selected : "";
}

function applyFilters(resetVisible = false) {
  if (resetVisible) state.visible = 12;
  const query = $("#search-input").value.trim().toLowerCase();
  const category = $("#category-filter").value;
  const [sortKey, direction] = $("#sort-select").value.split("-");
  state.filtered = state.books.filter(book => {
    const haystack = [book.title, book.isbn, book.category, authorName(book), book.publisher?.name].filter(Boolean).join(" ").toLowerCase();
    return (!query || haystack.includes(query)) && (!category || book.category === category);
  });
  state.filtered.sort((a, b) => {
    const left = sortKey === "title" ? (a.title || "") : Number(a[sortKey] ?? Number.MAX_SAFE_INTEGER);
    const right = sortKey === "title" ? (b.title || "") : Number(b[sortKey] ?? Number.MAX_SAFE_INTEGER);
    const result = typeof left === "string" ? left.localeCompare(right) : left - right;
    return direction === "desc" ? -result : result;
  });
  renderBooks();
}

function renderBooks() {
  const list = $("#book-list");
  list.className = `book-grid${state.view === "list" ? " list" : ""}`;
  const visible = state.filtered.slice(0, state.visible);
  list.innerHTML = visible.map(book => `
    <article class="book-card" data-isbn="${escapeHtml(book.isbn)}">
      ${coverMarkup(book)}
      <div class="book-info">
        <div>
          <span class="book-category">${escapeHtml(book.category || "Uncategorized")}</span>
          <h3>${escapeHtml(book.title || "Untitled")}</h3>
          <p class="book-author">${escapeHtml(authorName(book))}</p>
        </div>
        <div class="book-meta"><span>ISBN ${escapeHtml(book.isbn)}</span><span>${book.year || "Year —"}</span><span>${book.page ? `${book.page} pages` : "Pages —"}</span></div>
        <div class="book-price">${Number.isFinite(book.price) ? `$${Number(book.price).toFixed(2)}` : "Price —"}</div>
      </div>
      <div class="card-actions">
        <button type="button" data-edit="${escapeHtml(book.isbn)}">Edit</button>
        <button type="button" class="delete" data-delete="${escapeHtml(book.isbn)}">Delete</button>
      </div>
    </article>`).join("");
  activateCoverFallbacks(list);
  hydrateVerifiedCovers(list);
  $("#empty-state").hidden = state.filtered.length !== 0;
  $("#load-more").hidden = state.visible >= state.filtered.length;
  $("#result-summary").textContent = state.filtered.length === state.books.length
    ? `${state.books.length} books in the database`
    : `${state.filtered.length} of ${state.books.length} books match your filters`;
}

function openBookDialog(book = null) {
  state.editingIsbn = book?.isbn || null;
  const form = $("#book-form");
  form.reset();
  $("#form-error").textContent = "";
  $("#form-kicker").textContent = book ? "UPDATE RECORD" : "NEW RECORD";
  $("#form-title").textContent = book ? "Edit book" : "Add a book";
  $("#save-book").textContent = book ? "Save changes" : "Create book";
  const fields = form.elements;
  fields.isbn.disabled = Boolean(book);
  if (book) {
    fields.title.value = book.title || "";
    fields.isbn.value = book.isbn || "";
    fields.category.value = book.category || "";
    fields.price.value = book.price ?? "";
    fields.year.value = book.year ?? "";
    fields.page.value = book.page ?? "";
    fields.publisherName.value = book.publisher?.name || "";
    fields.publisherId.value = book.publisher?.id ?? "";
    fields.authorFirst.value = book.author?.firstName || "";
    fields.authorLast.value = book.author?.lastName || "";
    fields.authorId.value = book.author?.identityNo || "";
    fields.coverPhoto.value = book.coverPhoto || "";
    fields.description.value = book.description || "";
  }
  $("#book-dialog").showModal();
}

function formPayload(form, editing) {
  const values = Object.fromEntries(new FormData(form).entries());
  const payload = { title: values.title.trim() };
  if (!editing) payload.isbn = values.isbn.trim();
  for (const key of ["category", "coverPhoto", "description"]) if (values[key]?.trim()) payload[key] = values[key].trim();
  for (const key of ["price", "year", "page"]) if (values[key] !== "") payload[key] = key === "price" ? Number(values[key]) : Number.parseInt(values[key], 10);
  const hasPublisher = values.publisherName || values.publisherId;
  if (hasPublisher) payload.publisher = { id: Number.parseInt(values.publisherId, 10), name: values.publisherName.trim() };
  const hasAuthor = values.authorFirst || values.authorLast || values.authorId;
  if (hasAuthor) payload.author = { identityNo: values.authorId.trim(), firstName: values.authorFirst.trim(), lastName: values.authorLast.trim() };
  return payload;
}

function setSummarySource(text = "", url = "") {
  const source = $("#summary-source");
  source.hidden = !text;
  source.innerHTML = text
    ? `${escapeHtml(text)}${url ? ` · <a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">View source</a>` : ""}`
    : "";
}

async function loadBookSummary(book) {
  const selectedIsbn = book.isbn;
  if (book.description) {
    $("#details-description").textContent = book.description;
    setSummarySource("Summary saved with this book");
    return;
  }

  $("#details-description").textContent = "Looking for a summary in Open Library…";
  $("#details-description").classList.add("loading-summary");
  setSummarySource();
  try {
    if (!summaryCache.has(selectedIsbn)) {
      summaryCache.set(selectedIsbn, await api(`/book-summary/${encodeURIComponent(selectedIsbn)}`));
    }
    const result = summaryCache.get(selectedIsbn);
    if (state.selectedIsbn !== selectedIsbn) return;
    $("#details-description").textContent = result.summary || "No summary is available for this book.";
    if (result.summary) setSummarySource("Summary provided by Open Library", result.source_url || "");
  } catch {
    if (state.selectedIsbn !== selectedIsbn) return;
    $("#details-description").textContent = "No summary is available for this book.";
  } finally {
    if (state.selectedIsbn === selectedIsbn) $("#details-description").classList.remove("loading-summary");
  }
}

function openDetailsDialog(book) {
  if (!book) return;
  state.selectedIsbn = book.isbn;
  $("#details-cover").outerHTML = coverMarkup(book, "details-cover").replace('<div class="details-cover"', '<div class="details-cover" id="details-cover"');
  $("#details-category").textContent = book.category || "BOOK DETAILS";
  $("#details-title").textContent = book.title || "Untitled";
  $("#details-author").textContent = `by ${authorName(book)}`;
  const facts = [
    ["ISBN", book.isbn || "—"],
    ["Published", book.year || "—"],
    ["Pages", book.page || "—"],
    ["Publisher", book.publisher?.name || "—"],
    ["Price", Number.isFinite(book.price) ? `$${Number(book.price).toFixed(2)}` : "—"],
  ];
  $("#details-facts").innerHTML = facts.map(([label, value]) => `<div><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`).join("");
  $("#details-description").textContent = "";
  setSummarySource();
  activateCoverFallbacks($("#details-dialog"));
  hydrateVerifiedCovers($("#details-dialog"));
  $("#details-dialog").showModal();
  loadBookSummary(book);
}

async function submitBook(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const save = $("#save-book");
  save.disabled = true;
  $("#form-error").textContent = "";
  try {
    const editing = Boolean(state.editingIsbn);
    const payload = formPayload(form, editing);
    await api(editing ? `/books/${encodeURIComponent(state.editingIsbn)}` : "/books", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    $("#book-dialog").close();
    showToast(editing ? "Book updated successfully." : "Book created successfully.");
    await loadBooks({ quiet: true });
  } catch (error) {
    $("#form-error").textContent = error.message;
  } finally {
    save.disabled = false;
  }
}

function openDeleteDialog(isbn) {
  const book = state.books.find(item => item.isbn === isbn);
  state.deletingIsbn = isbn;
  $("#delete-message").textContent = `“${book?.title || isbn}” will be removed from MongoDB. This action cannot be undone.`;
  $("#delete-dialog").showModal();
}

async function submitDelete(event) {
  event.preventDefault();
  try {
    await api(`/books/${encodeURIComponent(state.deletingIsbn)}`, { method: "DELETE" });
    $("#delete-dialog").close();
    showToast("Book deleted from MongoDB.");
    await loadBooks({ quiet: true });
  } catch (error) {
    showToast(error.message, true);
  }
}

function updateCommands() {
  const isbn = $("#command-isbn").value.trim() || "9780000000002";
  const base = window.location.origin;
  $("#command-get").textContent = `curl -i ${base}/books/${isbn}`;
  $("#command-post").textContent = `curl -i -X POST ${base}/books \\\n  -H 'Content-Type: application/json' \\\n  -d '{"isbn":"${isbn}","title":"Temporary API Test Book","price":12.5}'`;
  $("#command-patch").textContent = `curl -i -X PATCH ${base}/books/${isbn} \\\n  -H 'Content-Type: application/json' \\\n  -d '{"price":30.0}'`;
  $("#command-delete").textContent = `curl -i -X DELETE ${base}/books/${isbn}`;
}

async function copyCommand(id, button) {
  const text = $(`#${id}`).textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text; document.body.append(area); area.select(); document.execCommand("copy"); area.remove();
  }
  const original = button.textContent;
  button.textContent = "Copied";
  setTimeout(() => { button.textContent = original; }, 1300);
}

function showToast(message, error = false) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.className = `toast show${error ? " error" : ""}`;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.className = "toast"; }, 2600);
}

document.addEventListener("click", event => {
  const add = event.target.closest('[data-action="add-book"]');
  if (add) openBookDialog();
  const edit = event.target.closest("[data-edit]");
  if (edit) { event.stopPropagation(); openBookDialog(state.books.find(book => book.isbn === edit.dataset.edit)); }
  const remove = event.target.closest("[data-delete]");
  if (remove) { event.stopPropagation(); openDeleteDialog(remove.dataset.delete); }
  const card = event.target.closest(".book-card");
  if (card && !event.target.closest("button")) openDetailsDialog(state.books.find(book => book.isbn === card.dataset.isbn));
  if (event.target.closest("[data-close-dialog]")) $("#book-dialog").close();
  if (event.target.closest("[data-close-delete]")) $("#delete-dialog").close();
  if (event.target.closest("[data-close-details]")) $("#details-dialog").close();
  if (event.target.closest("[data-details-edit]")) {
    const book = state.books.find(item => item.isbn === state.selectedIsbn);
    $("#details-dialog").close();
    openBookDialog(book);
  }
  if (event.target.closest("[data-details-delete]")) {
    const isbn = state.selectedIsbn;
    $("#details-dialog").close();
    openDeleteDialog(isbn);
  }
  const view = event.target.closest("[data-view]");
  if (view) {
    state.view = view.dataset.view;
    $$("[data-view]").forEach(button => { button.classList.toggle("active", button === view); button.setAttribute("aria-pressed", button === view); });
    renderBooks();
  }
  const header = event.target.closest(".command-header");
  if (header) {
    const card = header.closest(".command-card");
    const body = $(".command-body", card);
    const open = body.hidden;
    body.hidden = !open; card.classList.toggle("active", open); header.setAttribute("aria-expanded", String(open));
    header.lastElementChild.textContent = open ? "−" : "+";
  }
  const copy = event.target.closest("[data-copy]");
  if (copy) copyCommand(copy.dataset.copy, copy);
});

$("#search-input").addEventListener("input", () => applyFilters(true));
$("#category-filter").addEventListener("change", () => applyFilters(true));
$("#sort-select").addEventListener("change", () => applyFilters(true));
$("#reset-filters").addEventListener("click", () => { $("#search-input").value = ""; $("#category-filter").value = ""; applyFilters(true); });
$("#load-more").addEventListener("click", () => { state.visible += 12; renderBooks(); });
$("#book-form").addEventListener("submit", submitBook);
$("#delete-form").addEventListener("submit", submitDelete);
$("#command-isbn").addEventListener("input", updateCommands);

updateCommands();
loadBooks();
