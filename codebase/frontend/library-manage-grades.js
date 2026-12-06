/* Review the indexed conflicts before handing an immutable selection to the writer. */
(function (root) {
  "use strict";
  function selectionCounts(selected, rows) {
    const newer = { mine: 0, file: 0, unknown: 0 };
    for (const row of rows) newer[row.newer || "unknown"]++;
    return { selected, waiting: rows.length, skipped: selected - rows.length, newer };
  }
  const enabled = photos => photos.some(photo => photo.import_waiting);
  const applicable = (rows, choice) => choice === "newer" ? rows.filter(row => row.newer) : rows;
  const number = value => value.toLocaleString();
  const photos = value => `${number(value)} ${value === 1 ? "photo" : "photos"}`;
  const pathName = path => path.split(/[\\/]/).at(-1).replace("|copy|", " · ");
  function create({ api, status, changed }) {
    const { make } = root.HDRLibraryDialogs;
    const date = value => value ? new Date(value).toLocaleString() : "Unknown";
    let active = false;
    async function open(paths, labels = new Map()) {
      if (active) return;
      active = true;
      let dialog;
      try {
        const { selected, rows } = await api("/api/library/manage-grades/review", { paths });
        const { waiting, skipped, newer } = selectionCounts(selected, rows);
        const unknown = rows.filter(row => !row.local_date || !row.imported_date).length;
        const ties = newer.unknown - unknown;
        const manual = [unknown && `${number(unknown)} with unknown date`, ties && `${number(ties)} with tied dates`].filter(Boolean).join(", ");
        dialog = make("dialog", "application-dialog library-ask library-manage-grades");
        dialog.setAttribute("aria-labelledby", "manage-grades-title");
        const form = make("form");
        const header = make("div", "application-dialog-header"), words = make("div");
        const title = make("h2", "", "Manage Grades"); title.id = "manage-grades-title";
        words.append(title, make("p", "", `${photos(selected)} selected`)); header.append(words);
        const body = make("div", "library-ask-body");
        const counts = make("div", "library-manage-counts");
        const waitingCount = make("span", "library-manage-waiting", `${number(waiting)} ${waiting === 1 ? "has" : "have"} an imported grade waiting`);
        waitingCount.dataset.count = waiting;
        const skippedCount = make("span", "", `${number(skipped)} skipped: nothing to apply`);
        skippedCount.dataset.count = skipped;
        counts.append(waitingCount, skippedCount);
        const options = make("fieldset", "library-manage-options");
        options.setAttribute("aria-label", "Which grades to keep");
        for (const [value, label, hint] of [
          ["mine", "Keep the grades on this computer", "Leave this computer's grades in place and clear the badges."],
          ["file", "Use the imported grades", "Replace this computer's grades with the imported ones."],
          ["newer", "Use whichever is newer", `${number(newer.file)} imported, ${number(newer.mine)} kept.${manual ? ` ${manual} — choose manually.` : ""}`],
          ["both", "Keep both", "Bring each imported grade in as a virtual copy beside the photo."],
        ]) {
          const row = make("label", "library-manage-option"), input = make("input"), copy = make("span");
          input.type = "radio"; input.name = "choice"; input.value = value; input.checked = value === "mine"; input.disabled = !waiting;
          copy.append(make("strong", "", label), make("span", "", hint));
          row.append(input, copy); options.append(row);
        }
        const keep = make("label", "library-manage-keep"), retain = make("input");
        retain.type = "checkbox"; retain.checked = true; retain.disabled = !waiting;
        keep.append(retain, make("span", "", "Keep the grade I don't choose as the previous grade, so it can be restored"));
        const details = make("details"), summary = make("summary", "", `Show the ${photos(waiting)}`);
        const list = make("div", "library-manage-files");
        const table = make("table"), heading = make("thead"), headings = make("tr");
        for (const text of ["Photo", "This computer", "Imported"]) headings.append(make("th", "", text));
        heading.append(headings);
        const records = make("tbody"); table.append(heading, records);
        const more = make("button", "button-secondary", "Show more photos"); more.type = "button";
        // Keep the initial render small even for a whole-library selection.
        let shown = 0;
        const showPage = () => {
          for (const row of rows.slice(shown, shown + 100)) {
            const line = make("tr"), name = make("td", "", labels.get(row.path) || pathName(row.path)); name.title = row.path;
            line.append(name, make("td", "", date(row.local_date)), make("td", "", date(row.imported_date)));
            records.append(line); shown++;
          }
          more.hidden = shown >= rows.length;
        };
        details.addEventListener("toggle", () => { if (details.open && !shown) showPage(); });
        more.onclick = showPage;
        list.append(table, more); details.append(summary, list);
        const error = make("p"); error.setAttribute("role", "alert");
        body.append(counts, options, keep);
        if (waiting) body.append(details);
        body.append(make("p", "", "Nothing is written until you apply. After the work finishes, use Edit › Undo to take it back."), error);
        const footer = make("div", "app-dialog-actions"), applies = make("span", "library-manage-applies");
        const cancel = make("button", "button-secondary", "Cancel"), apply = make("button", "button-primary");
        cancel.type = "button"; apply.type = "submit";
        let submitting = false;
        const choice = () => form.elements.choice.value;
        function refresh() {
          const count = applicable(rows, choice()).length;
          applies.textContent = `Applies to ${number(count)} of ${number(selected)}`;
          apply.textContent = `Apply to ${photos(count)}`;
          apply.disabled = submitting || !count;
        }
        footer.append(applies, cancel, apply); form.append(header, body, footer);
        dialog.append(form); document.body.append(dialog);
        form.addEventListener("change", refresh);
        cancel.onclick = () => dialog.close();
        dialog.addEventListener("cancel", event => { if (submitting) event.preventDefault(); });
        form.addEventListener("submit", async event => {
          event.preventDefault();
          const value = choice(), eligible = applicable(rows, value);
          if (submitting || !eligible.length) return;
          submitting = true; refresh(); cancel.disabled = true; error.textContent = "";
          try {
            const result = await api("/api/library/manage-grades", {
              rows: eligible.map(({path, local, imported}) => ({path, local, imported})), choice: value, retain: retain.checked,
            });
            dialog.close();
            status(result.queued ? `Manage Grades queued for ${photos(result.queued)}. See Library Activity.` : "No additional grades were queued. Check Library Activity.");
            changed();
          } catch (failure) { error.textContent = failure.message; }
          finally { submitting = false; refresh(); cancel.disabled = false; }
        });
        await new Promise(resolve => {
          dialog.addEventListener("close", resolve, { once: true });
          refresh(); dialog.showModal(); cancel.focus();
        });
      } catch (error) { status(error.message); }
      finally { dialog?.remove(); active = false; }
    }
    function badge({path, name}) {
      const button = make("button", "library-colour-note library-import-badge", "Grade needs attention");
      button.type = "button"; button.title = "Review the imported grade"; button.draggable = false;
      button.addEventListener("click", event => { event.stopPropagation(); void open([path], new Map([[path, name]])); });
      button.addEventListener("dblclick", event => event.stopPropagation());
      return button;
    }
    return { open, badge };
  }
  const api = Object.freeze({ create, selectionCounts, enabled, applicable });
  if (typeof module !== "undefined") module.exports = api;
  else root.HDRLibraryManageGrades = api;
})(typeof window === "undefined" ? globalThis : window);
