const STORAGE_KEY = "itfTrackerData";
const LOG_PAGE_SIZE = 10;
const REMINDER_CONFIG_STORAGE_KEY = "itfEncounterReminderConfig";
const DEFAULT_ENCOUNTER_REMINDER_INTERVAL_MS = 30_000;

// App data shape:
// {
//   encounters: [
//     { hasDrop: boolean, timestamp: string, mapNumber: number }
//   ]
// }
let state = loadState();
let newlyAddedEncounter = null;
let previousTotalEncounters = null;
let previousTotalMaps = null;
let previousTotalDrops = null;
let previousDryStreakEncounter = null;
let previousDryStreakMap = null;
let currentLogPage = 1;
let lastEncounterButtonClickAt = Date.now();
let reminderTickerId = null;
let reminderWarningActive = false;
let reminderConfig = loadReminderConfig();

const totalEncountersEl = document.getElementById("totalEncounters");
const totalMapsEl = document.getElementById("totalMaps");
const totalDropsEl = document.getElementById("totalDrops");
const dryStreakEncounterEl = document.getElementById("dryStreakEncounter");
const dryStreakMapEl = document.getElementById("dryStreakMap");
const dropHistoryBodyEl = document.getElementById("dropHistoryBody");
const encounterReminderWarningEl = document.getElementById("encounterReminderWarning");
const encounterLogBodyEl = document.getElementById("encounterLogBody");
const logPrevBtn = document.getElementById("logPrevBtn");
const logNextBtn = document.getElementById("logNextBtn");
const logPageInfoEl = document.getElementById("logPageInfo");

const encounterBtn = document.getElementById("encounterBtn");
const sameMapBtn = document.getElementById("sameMapBtn");
const dropBtn = document.getElementById("dropBtn");
const resetBtn = document.getElementById("resetBtn");
const reminderConfigBtn = document.getElementById("reminderConfigBtn");
const reminderConfigPanelEl = document.getElementById("reminderConfigPanel");
const reminderEnabledInputEl = document.getElementById("reminderEnabledInput");
const reminderSecondsInputEl = document.getElementById("reminderSecondsInput");
const saveReminderConfigBtn = document.getElementById("saveReminderConfigBtn");

encounterBtn.addEventListener("click", onAddEncounter);
sameMapBtn.addEventListener("click", onAddEncounterSameMap);
dropBtn.addEventListener("click", onRecordDrop);
resetBtn.addEventListener("click", onReset);
encounterLogBodyEl.addEventListener("click", onEncounterLogAction);
logPrevBtn.addEventListener("click", onPrevLogPage);
logNextBtn.addEventListener("click", onNextLogPage);
reminderConfigBtn.addEventListener("click", onToggleReminderConfigPanel);
saveReminderConfigBtn.addEventListener("click", onSaveReminderConfig);

normalizeMapNumbers();
syncReminderConfigForm();
render();
startEncounterReminder();

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return { encounters: [] };
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.encounters)) {
      return { encounters: [] };
    }

    return {
      encounters: parsed.encounters.map((entry, index) => ({
        hasDrop: Boolean(entry?.hasDrop),
        timestamp:
          typeof entry?.timestamp === "string" && entry.timestamp
            ? entry.timestamp
            : "",
        mapNumber:
          Number.isInteger(entry?.mapNumber) && entry.mapNumber > 0
            ? entry.mapNumber
            : index + 1,
      })),
    };
  } catch (error) {
    console.warn("Failed to parse saved tracker data. Starting fresh.", error);
    return { encounters: [] };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function onAddEncounter() {
  const newMapNumber = getTotalMapsRun() + 1;
  state.encounters.push({
    hasDrop: false,
    timestamp: new Date().toISOString(),
    mapNumber: newMapNumber,
  });
  newlyAddedEncounter = state.encounters.length;
  currentLogPage = 1;
  resetEncounterReminderCounter();
  saveState();
  render();
}

function onAddEncounterSameMap() {
  const currentMapNumber = getTotalMapsRun();
  if (currentMapNumber === 0) {
    alert("No map exists yet. Add a new-map encounter first.");
    return;
  }

  state.encounters.push({
    hasDrop: false,
    timestamp: new Date().toISOString(),
    mapNumber: currentMapNumber,
  });
  newlyAddedEncounter = state.encounters.length;
  currentLogPage = 1;
  resetEncounterReminderCounter();
  saveState();
  render();
}

function onRecordDrop() {
  if (state.encounters.length === 0) {
    alert("Add an encounter first.");
    return;
  }

  const currentEncounter = state.encounters.length;
  const currentEncounterEntry = state.encounters[currentEncounter - 1];
  const alreadyRecorded = currentEncounterEntry.hasDrop;

  if (alreadyRecorded) {
    alert(`Encounter #${currentEncounter} is already marked as a drop.`);
    return;
  }

  currentEncounterEntry.hasDrop = true;
  saveState();
  render();
}

function onReset() {
  const confirmed = confirm("Reset all encounter and drop data?");
  if (!confirmed) {
    return;
  }

  state = { encounters: [] };
  saveState();
  render();
}

function render() {
  const totalEncounters = state.encounters.length;
  const totalMaps = getTotalMapsRun();
  const dropHistoryRows = getDropHistoryRows();
  const dropEncounterNumbers = dropHistoryRows.map((drop) => drop.encounterNumber);
  const dryStreakEncounter = getDryStreakEncounter(totalEncounters, dropEncounterNumbers);
  const dryStreakMap = getDryStreakMap(totalMaps, dropHistoryRows);

  if (previousTotalEncounters !== null && previousTotalEncounters !== totalEncounters) {
    animateStatChange(totalEncountersEl);
  }
  if (previousTotalMaps !== null && previousTotalMaps !== totalMaps) {
    animateStatChange(totalMapsEl);
  }
  if (previousTotalDrops !== null && previousTotalDrops !== dropHistoryRows.length) {
    animateStatChange(totalDropsEl);
  }
  if (previousDryStreakEncounter !== null && previousDryStreakEncounter !== dryStreakEncounter) {
    animateStatChange(dryStreakEncounterEl);
  }
  if (previousDryStreakMap !== null && previousDryStreakMap !== dryStreakMap) {
    animateStatChange(dryStreakMapEl);
  }

  totalEncountersEl.textContent = String(totalEncounters);
  totalMapsEl.textContent = String(totalMaps);
  totalDropsEl.textContent = String(dropHistoryRows.length);
  dryStreakEncounterEl.textContent = String(dryStreakEncounter);
  dryStreakMapEl.textContent = String(dryStreakMap);
  previousTotalEncounters = totalEncounters;
  previousTotalMaps = totalMaps;
  previousTotalDrops = dropHistoryRows.length;
  previousDryStreakEncounter = dryStreakEncounter;
  previousDryStreakMap = dryStreakMap;

  renderDropHistory(dropHistoryRows);
  renderEncounterLog();
  renderEncounterReminderWarning();
}

function renderEncounterLog() {
  encounterLogBodyEl.innerHTML = "";
  const totalEntries = state.encounters.length;
  const totalPages = Math.max(1, Math.ceil(totalEntries / LOG_PAGE_SIZE));
  currentLogPage = Math.min(Math.max(currentLogPage, 1), totalPages);

  if (totalEntries === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.textContent = "No encounters yet.";
    row.appendChild(cell);
    encounterLogBodyEl.appendChild(row);
    updateLogPaginationControls(totalPages);
    return;
  }

  // Descending order: newest encounter first, paginated.
  const startIndex = totalEntries - 1 - (currentLogPage - 1) * LOG_PAGE_SIZE;
  const endIndex = Math.max(-1, startIndex - LOG_PAGE_SIZE);

  for (let index = startIndex; index > endIndex; index -= 1) {
    const encounter = index + 1;
    const entry = state.encounters[index];
    const row = document.createElement("tr");
    if (encounter === newlyAddedEncounter) {
      row.classList.add("new-encounter-row");
    }

    const encounterCell = document.createElement("td");
    encounterCell.textContent = `#${encounter}`;

    const mapCell = document.createElement("td");
    mapCell.textContent = `#${entry.mapNumber}`;

    const dropCell = document.createElement("td");
    dropCell.textContent = entry.hasDrop ? "Yes" : "No";

    const timeCell = document.createElement("td");
    timeCell.textContent = formatTimestamp(entry.timestamp);

    const actionsCell = document.createElement("td");
    const actionsWrap = document.createElement("div");
    actionsWrap.className = "row-actions";

    const dropYesBtn = document.createElement("button");
    dropYesBtn.className = "small-btn";
    dropYesBtn.dataset.action = "dropYes";
    dropYesBtn.dataset.encounter = String(encounter);
    dropYesBtn.textContent = "Toggle Drop";

    const sameMapBtn = document.createElement("button");
    sameMapBtn.className = "small-btn";
    sameMapBtn.dataset.action = "sameMapPrev";
    sameMapBtn.dataset.encounter = String(encounter);
    sameMapBtn.textContent = "Toggle Same Map";

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "small-btn delete";
    deleteBtn.dataset.action = "delete";
    deleteBtn.dataset.encounter = String(encounter);
    deleteBtn.textContent = "Delete";

    actionsWrap.appendChild(dropYesBtn);
    actionsWrap.appendChild(sameMapBtn);
    actionsWrap.appendChild(deleteBtn);
    actionsCell.appendChild(actionsWrap);

    row.appendChild(encounterCell);
    row.appendChild(mapCell);
    row.appendChild(dropCell);
    row.appendChild(timeCell);
    row.appendChild(actionsCell);
    encounterLogBodyEl.appendChild(row);
  }

  newlyAddedEncounter = null;
  updateLogPaginationControls(totalPages);
}

function onEncounterLogAction(event) {
  const button = event.target.closest("button");
  if (!button) {
    return;
  }

  const action = button.dataset.action;
  const encounter = Number(button.dataset.encounter);

  if (!Number.isInteger(encounter) || encounter < 1 || encounter > state.encounters.length) {
    return;
  }

  if (action === "dropYes") {
    setDropYesForEncounter(encounter);
    return;
  }

  if (action === "sameMapPrev") {
    setEncounterSameAsPreviousMap(encounter);
    return;
  }

  if (action === "delete") {
    deleteEncounter(encounter);
  }
}

function setDropYesForEncounter(encounter) {
  const entry = state.encounters[encounter - 1];
  entry.hasDrop = !entry.hasDrop;

  saveState();
  render();
}

function setEncounterSameAsPreviousMap(encounter) {
  if (encounter === 1) {
    alert("Encounter #1 has no previous record.");
    return;
  }

  const entry = state.encounters[encounter - 1];
  const previousEntry = state.encounters[encounter - 2];

  const isCurrentlySameAsPrevious = entry.mapNumber === previousEntry.mapNumber;
  if (isCurrentlySameAsPrevious) {
    // Toggle off "same map": split this encounter to the next map slot.
    entry.mapNumber = previousEntry.mapNumber + 1;
  } else {
    // Toggle on "same map": match previous encounter's map.
    entry.mapNumber = previousEntry.mapNumber;
  }

  normalizeMapNumbers();

  saveState();
  render();
}

function deleteEncounter(encounter) {
  const confirmed = confirm(`Delete encounter #${encounter}? This will re-number later encounters.`);
  if (!confirmed) {
    return;
  }

  state.encounters.splice(encounter - 1, 1);
  normalizeMapNumbers();

  saveState();
  render();
}

function getDropEncounterNumbers() {
  const dropEncounterNumbers = [];
  for (let index = 0; index < state.encounters.length; index += 1) {
    if (state.encounters[index].hasDrop) {
      dropEncounterNumbers.push(index + 1);
    }
  }

  return dropEncounterNumbers;
}

function getDropHistoryRows() {
  const rows = [];
  let previousDrop = null;

  for (let index = 0; index < state.encounters.length; index += 1) {
    const entry = state.encounters[index];
    if (!entry.hasDrop) {
      continue;
    }

    const currentDrop = {
      dropIndex: rows.length + 1,
      encounterNumber: index + 1,
      mapNumber: entry.mapNumber,
      timestamp: entry.timestamp,
      mapStreakFromLast: previousDrop ? entry.mapNumber - previousDrop.mapNumber : null,
      encounterStreakFromLast: previousDrop ? index + 1 - previousDrop.encounterNumber : null,
    };

    rows.push(currentDrop);
    previousDrop = currentDrop;
  }

  return rows;
}

function renderDropHistory(dropHistoryRows) {
  dropHistoryBodyEl.innerHTML = "";

  if (dropHistoryRows.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.textContent = "No drops recorded yet.";
    row.appendChild(cell);
    dropHistoryBodyEl.appendChild(row);
    return;
  }

  for (let index = dropHistoryRows.length - 1; index >= 0; index -= 1) {
    const drop = dropHistoryRows[index];
    const row = document.createElement("tr");

    const dropIndexCell = document.createElement("td");
    dropIndexCell.textContent = String(drop.dropIndex);

    const mapCell = document.createElement("td");
    mapCell.textContent = `#${drop.mapNumber}`;

    const timeCell = document.createElement("td");
    timeCell.textContent = formatTimestamp(drop.timestamp);

    const mapStreakCell = document.createElement("td");
    mapStreakCell.textContent =
      drop.mapStreakFromLast === null ? "-" : String(drop.mapStreakFromLast);

    const encounterStreakCell = document.createElement("td");
    encounterStreakCell.textContent =
      drop.encounterStreakFromLast === null ? "-" : String(drop.encounterStreakFromLast);

    row.appendChild(dropIndexCell);
    row.appendChild(mapCell);
    row.appendChild(mapStreakCell);
    row.appendChild(encounterStreakCell);
    row.appendChild(timeCell);
    dropHistoryBodyEl.appendChild(row);
  }
}

/** Encounters since the last recorded drop: total encounters minus latest drop encounter #. */
function getDryStreakEncounter(totalEncounters, dropEncounterNumbers) {
  if (totalEncounters === 0) {
    return 0;
  }
  if (dropEncounterNumbers.length === 0) {
    return totalEncounters;
  }
  const latestDropEncounter = dropEncounterNumbers[dropEncounterNumbers.length - 1];
  return totalEncounters - latestDropEncounter;
}

/** Maps since the last recorded drop: total maps minus latest drop map #. */
function getDryStreakMap(totalMaps, dropHistoryRows) {
  if (totalMaps === 0) {
    return 0;
  }
  if (dropHistoryRows.length === 0) {
    return totalMaps;
  }
  const latestDropMap = dropHistoryRows[dropHistoryRows.length - 1].mapNumber;
  return totalMaps - latestDropMap;
}

function formatTimestamp(timestamp) {
  if (!timestamp) {
    return "-";
  }

  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }

  return date.toLocaleString();
}

function getTotalMapsRun() {
  if (state.encounters.length === 0) {
    return 0;
  }

  let maxMapNumber = 0;
  for (const encounter of state.encounters) {
    if (encounter.mapNumber > maxMapNumber) {
      maxMapNumber = encounter.mapNumber;
    }
  }

  return maxMapNumber;
}

function normalizeMapNumbers() {
  const remap = new Map();
  let nextMapNumber = 1;

  for (const encounter of state.encounters) {
    if (!remap.has(encounter.mapNumber)) {
      remap.set(encounter.mapNumber, nextMapNumber);
      nextMapNumber += 1;
    }

    encounter.mapNumber = remap.get(encounter.mapNumber);
  }
}

function animateStatChange(element) {
  element.classList.remove("stat-slide");
  // Force reflow so repeated value changes retrigger animation reliably.
  void element.offsetWidth;
  element.classList.add("stat-slide");
}

function onPrevLogPage() {
  if (currentLogPage <= 1) {
    return;
  }

  currentLogPage -= 1;
  renderEncounterLog();
}

function onNextLogPage() {
  const totalPages = Math.max(1, Math.ceil(state.encounters.length / LOG_PAGE_SIZE));
  if (currentLogPage >= totalPages) {
    return;
  }

  currentLogPage += 1;
  renderEncounterLog();
}

function updateLogPaginationControls(totalPages) {
  logPageInfoEl.textContent = `Page ${currentLogPage} / ${totalPages}`;
  logPrevBtn.disabled = currentLogPage <= 1;
  logNextBtn.disabled = currentLogPage >= totalPages;
}

function startEncounterReminder() {
  if (reminderTickerId !== null) {
    clearInterval(reminderTickerId);
    reminderTickerId = null;
  }

  if (!reminderConfig.enabled || reminderConfig.intervalMs <= 0) {
    reminderWarningActive = false;
    renderEncounterReminderWarning();
    return;
  }

  reminderTickerId = setInterval(() => {
    const elapsedMs = Date.now() - lastEncounterButtonClickAt;
    const shouldShowWarning = elapsedMs >= reminderConfig.intervalMs;
    if (shouldShowWarning !== reminderWarningActive) {
      reminderWarningActive = shouldShowWarning;
      renderEncounterReminderWarning();
    }
  }, 1000);
}

function resetEncounterReminderCounter() {
  lastEncounterButtonClickAt = Date.now();
  if (reminderWarningActive) {
    reminderWarningActive = false;
  }
  renderEncounterReminderWarning();
}

function renderEncounterReminderWarning() {
  if (!encounterReminderWarningEl) {
    return;
  }

  if (!reminderConfig.enabled || !reminderWarningActive) {
    encounterReminderWarningEl.classList.add("hidden");
    return;
  }

  const seconds = Math.floor(reminderConfig.intervalMs / 1000);
  encounterReminderWarningEl.textContent = `Warning: ${seconds}s passed. If you run a map, don't forget to press +1 Encounter.`;
  encounterReminderWarningEl.classList.remove("hidden");
}

function onToggleReminderConfigPanel() {
  reminderConfigPanelEl.classList.toggle("hidden");
}

function onSaveReminderConfig() {
  const parsedSeconds = Number(reminderSecondsInputEl.value);
  if (!Number.isInteger(parsedSeconds) || parsedSeconds < 1) {
    alert("Reminder timer must be a whole number of seconds (minimum 1).");
    return;
  }

  reminderConfig = {
    enabled: reminderEnabledInputEl.checked,
    intervalMs: parsedSeconds * 1000,
  };
  saveReminderConfig();
  resetEncounterReminderCounter();
  startEncounterReminder();
}

function syncReminderConfigForm() {
  reminderEnabledInputEl.checked = reminderConfig.enabled;
  reminderSecondsInputEl.value = String(Math.floor(reminderConfig.intervalMs / 1000));
}

function loadReminderConfig() {
  const raw = localStorage.getItem(REMINDER_CONFIG_STORAGE_KEY);
  if (!raw) {
    return {
      enabled: true,
      intervalMs: DEFAULT_ENCOUNTER_REMINDER_INTERVAL_MS,
    };
  }

  try {
    const parsed = JSON.parse(raw);
    const parsedIntervalMs = Number(parsed?.intervalMs);
    return {
      enabled: Boolean(parsed?.enabled),
      intervalMs:
        Number.isFinite(parsedIntervalMs) && parsedIntervalMs >= 1000
          ? Math.floor(parsedIntervalMs)
          : DEFAULT_ENCOUNTER_REMINDER_INTERVAL_MS,
    };
  } catch (error) {
    console.warn("Failed to parse reminder config. Using defaults.", error);
    return {
      enabled: true,
      intervalMs: DEFAULT_ENCOUNTER_REMINDER_INTERVAL_MS,
    };
  }
}

function saveReminderConfig() {
  localStorage.setItem(REMINDER_CONFIG_STORAGE_KEY, JSON.stringify(reminderConfig));
}
