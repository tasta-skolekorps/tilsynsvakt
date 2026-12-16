const osloZone = "Europe/Oslo";
const guardStorageKey = "tilsynsvakt.guard";
const guardListCacheKey = "tilsynsvakt.guards";
const checklistStorageKey = "tilsynsvakt.checklist";
const apiKeyStorageKey = "tilsynsvakt.apiKey";
const networkErrorMessage = "Får ikke kontakt med vaktlisten. Kontroller nettforbindelsen og prøv igjen.";
const weekdayNames = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const checklist = [
  { group: "Før vakten", label: "Motta permen med nøkler og instruks fra forrige vakt." },
  { group: "Før vakten", label: "Møt kl. 16:45 og gjør gymsalen klar til første aktivitet kl. 17:00." },
  { group: "Før vakten", label: "Still hoveddørene permanent åpne: trykk + 1, skann kortet og bruk koden fra permen." },
  { group: "Før vakten", label: "Åpne nedre inngang til garderobene når Tasta turn bruker den." },
  { group: "Ved start", label: "Kontroller at ytterdører og garderober er låst, bortsett fra hovedinngangen." },
  { group: "Under vakten", label: "Vær tilgjengelig for å hjelpe gruppene i gymsalen." },
  { group: "Ved avslutning", label: "Vent til siste gruppe har forlatt gymsalen. Lås hvis ingen flere grupper kommer." },
  { group: "Ved avslutning", label: "Gå inspeksjonsrunden. Lås nedre inngang og hoveddører; koden står i permen." },
  { group: "Ved avslutning", label: "Lås hoveddørene: trykk + 2, skann kortet og bruk koden fra permen." },
  { group: "Overlevering", label: "Lever permen hjemme hos neste vakt. Etter torsdag er neste vakt tirsdag." }
];

const state = {
  guardList: [],
  selectedGuardId: null,
  shifts: [],
  swaps: [],
  swapTarget: null,
  usagePlan: null,
  planDate: null,
  contacts: [],
  staticAvailable: false,
  apiAvailable: false
};

const elements = {
  guardSelect: document.querySelector("#guard-select"),
  guardStatus: document.querySelector("#guard-status"),
  notice: document.querySelector("#notice"),
  todayLabel: document.querySelector("#today-label"),
  planTitle: document.querySelector("#plan-title"),
  dayPicker: document.querySelector("#day-picker"),
  nowPanel: document.querySelector("#now-panel"),
  scheduleTitle: document.querySelector("#schedule-title"),
  currentActivity: document.querySelector("#current-activity"),
  currentTime: document.querySelector("#current-time"),
  planWarning: document.querySelector("#plan-warning"),
  planDay: document.querySelector("#plan-day"),
  todaySchedule: document.querySelector("#today-schedule"),
  nextHandover: document.querySelector("#next-handover"),
  rosterHandover: document.querySelector("#roster-handover"),
  myShifts: document.querySelector("#my-shifts"),
  allShifts: document.querySelector("#all-shifts"),
  swapRequests: document.querySelector("#swap-requests"),
  swapRequestsArea: document.querySelector("#swap-requests-area"),
  swapForm: document.querySelector("#swap-form"),
  swapSummary: document.querySelector("#swap-summary"),
  swapOwnShift: document.querySelector("#swap-own-shift"),
  contactList: document.querySelector("#contact-list"),
  checklistItems: document.querySelector("#checklist-items"),
  checklistProgress: document.querySelector("#checklist-progress"),
  checklistDate: document.querySelector("#checklist-date"),
  progressTrack: document.querySelector(".progress-track"),
  progressFill: document.querySelector("#progress-fill"),
  incidentDate: document.querySelector("#incident-date"),
  incidentPreview: document.querySelector("#incident-preview"),
  loginPanel: document.querySelector("#login-panel"),
  loginForm: document.querySelector("#login-form"),
  loginPassword: document.querySelector("#login-password"),
  loginError: document.querySelector("#login-error"),
  loginButton: document.querySelector("#login-form button[type=submit]"),
  logout: document.querySelector("#logout")
};

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

function osloDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: osloZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}

function todayIso() {
  const { year, month, day } = osloDateParts();
  return `${year}-${month}-${day}`;
}

function dateFromIso(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

function formatDate(value, options = { day: "2-digit", month: "2-digit", year: "numeric" }) {
  return new Intl.DateTimeFormat("nb-NO", { ...options, timeZone: osloZone }).format(dateFromIso(value));
}

function dayIndex(value) {
  return dateFromIso(value).getUTCDay();
}

function currentOsloMinutes() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: osloZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

function minuteOfDay(value) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function prettyPhone(value) {
  return value.length === 8 ? `${value.slice(0, 3)} ${value.slice(3, 5)} ${value.slice(5)}` : value;
}

function getSelectedGuard() {
  return state.guardList.find(guard => guard.id === state.selectedGuardId) ?? null;
}

function showNotice(message, kind = "info") {
  elements.notice.textContent = message;
  elements.notice.className = `notice notice-${kind}`;
  elements.notice.hidden = false;
}

function clearNotice() {
  elements.notice.hidden = true;
  elements.notice.textContent = "";
}

function shiftUrl(path) {
  const base = window.TILSYNSVAKT_CONFIG?.apiBaseUrl?.replace(/\/$/, "");
  if (!base) throw new Error("API-adressen mangler i konfigurasjonen.");
  return `${base}${path}`;
}

function getApiKey() {
  try {
    return localStorage.getItem(apiKeyStorageKey) || null;
  } catch {
    return null;
  }
}

function loginRequiredError(message = "Du må logge inn for å se vaktlisten.") {
  const error = new Error(message);
  error.status = 401;
  error.code = "access_key_required";
  return error;
}

function isLoginRequired(error) {
  return error?.status === 401 && error.code === "access_key_required";
}

function showLoginError(message) {
  elements.loginError.textContent = message;
  elements.loginError.hidden = false;
}

function clearLoginError() {
  elements.loginError.hidden = true;
  elements.loginError.textContent = "";
}

function clearApiData() {
  state.guardList = [];
  state.selectedGuardId = null;
  state.shifts = [];
  state.swaps = [];
  state.swapTarget = null;
  state.apiAvailable = false;
  elements.guardSelect.replaceChildren(new Option("Velg etternavn", ""));
  elements.guardSelect.disabled = true;
  elements.guardStatus.textContent = "Logg inn for å se navnelisten.";
  for (const container of [elements.myShifts, elements.allShifts]) {
    container.replaceChildren(node("p", "empty-state", "Logg inn for å se vaktlisten."));
  }
  elements.nextHandover.textContent = "Logg inn for å se neste vakt.";
  elements.rosterHandover.textContent = "Logg inn for å se overleveringen.";
  renderSignoff();
}

function requireLogin(message) {
  try {
    localStorage.removeItem(apiKeyStorageKey);
    localStorage.removeItem(guardListCacheKey);
  } catch {
    // Storage may be unavailable; the panel is still shown.
  }
  clearApiData();
  elements.loginPanel.hidden = false;
  elements.logout.hidden = true;
  if (message) showNotice(message, "error");
  elements.loginPassword.focus();
}

function showLoggedIn() {
  elements.loginPanel.hidden = true;
  elements.logout.hidden = false;
  elements.guardSelect.disabled = false;
  clearLoginError();
}

async function loadApiData() {
  await Promise.all([loadGuards(), loadShifts()]);
}

async function login(password) {
  let response;
  try {
    response = await fetch(shiftUrl("/api/auth/login"), {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password })
    });
  } catch {
    throw new Error(networkErrorMessage);
  }
  if (response.ok) {
    const result = await response.json().catch(() => ({}));
    if (typeof result.apiKey !== "string" || !result.apiKey) throw new Error("Innloggingen mislyktes. Prøv igjen.");
    return result.apiKey;
  }
  let problem = {};
  try {
    problem = await response.json();
  } catch {
    problem = {};
  }
  if (response.status === 401) throw new Error("Feil passord. Prøv igjen.");
  if (response.status === 429) throw new Error("For mange forsøk. Vent litt og prøv igjen.");
  throw new Error([problem.title, problem.detail].filter(Boolean).join(": ") || `Innloggingen mislyktes (${response.status}).`);
}

async function apiRequest(path, options = {}) {
  const apiKey = getApiKey();
  if (!apiKey) {
    requireLogin();
    throw loginRequiredError();
  }
  let response;
  try {
    response = await fetch(shiftUrl(path), {
      ...options,
      cache: "no-store",
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers, "X-Api-Key": apiKey }
    });
  } catch {
    throw new Error(networkErrorMessage);
  }
  if (response.ok) return response.status === 204 ? null : response.json();

  let problem;
  try {
    problem = await response.json();
  } catch {
    problem = {};
  }
  const error = new Error([problem.title, problem.detail].filter(Boolean).join(": ") || `Forespørselen mislyktes (${response.status}).`);
  error.status = response.status;
  error.code = problem.code;
  error.currentShift = problem.currentShift;
  if (isLoginRequired(error)) {
    requireLogin("Du må logge inn på nytt.");
    throw loginRequiredError("Du må logge inn på nytt.");
  }
  throw error;
}

async function loadStaticData() {
  const [planResult, contactsResult] = await Promise.allSettled([
    fetch("./data/usage-plan.json", { cache: "no-cache" }).then(response => {
      if (!response.ok) throw new Error("usage-plan");
      return response.json();
    }),
    fetch("./data/contacts.json", { cache: "no-cache" }).then(response => {
      if (!response.ok) throw new Error("contacts");
      return response.json();
    })
  ]);
  if (planResult.status === "fulfilled") state.usagePlan = planResult.value;
  if (contactsResult.status === "fulfilled") state.contacts = contactsResult.value;
  state.staticAvailable = planResult.status === "fulfilled" || contactsResult.status === "fulfilled";
  renderPlan();
  renderContacts();
  if (!state.staticAvailable) showNotice("Kunne ikke laste den lokale informasjonen. Prøv å laste siden på nytt.", "error");
}

function readStoredJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    localStorage.removeItem(key);
    return null;
  }
}

function sortGuardsByName(guards) {
  return [...guards].sort((a, b) => a.name.localeCompare(b.name, "nb", { sensitivity: "base" }));
}

function renderGuardOptions(guards, { fromCache = false } = {}) {
  state.guardList = guards;
  const saved = readStoredJson(guardStorageKey);
  elements.guardSelect.replaceChildren(new Option("Velg etternavn", ""));
  for (const guard of sortGuardsByName(guards)) elements.guardSelect.add(new Option(guard.name, String(guard.id)));
  const match = guards.find(guard => guard.id === Number(saved?.id));
  if (match) {
    state.selectedGuardId = match.id;
    elements.guardSelect.value = String(match.id);
    localStorage.setItem(guardStorageKey, JSON.stringify({ id: match.id, name: match.name }));
  } else if (saved && !fromCache) {
    localStorage.removeItem(guardStorageKey);
  }
}

async function loadGuards() {
  try {
    const guards = await apiRequest("/api/guards");
    renderGuardOptions(guards);
    localStorage.setItem(guardListCacheKey, JSON.stringify(guards.map(({ id, name }) => ({ id, name }))));
    state.apiAvailable = true;
    elements.guardStatus.textContent = guards.length ? "" : "Ingen tilsynsvakter er registrert ennå.";
    renderHandover();
  } catch (error) {
    if (isLoginRequired(error)) return;
    const cached = readStoredJson(guardListCacheKey);
    if (Array.isArray(cached) && cached.length) {
      renderGuardOptions(cached, { fromCache: true });
      elements.guardStatus.textContent = "Viser sist lagrede navneliste. Vaktlisten er ikke tilgjengelig akkurat nå.";
    } else {
      elements.guardStatus.textContent = "Kunne ikke laste navn fra vaktlisten.";
    }
    elements.guardSelect.disabled = true;
    showNotice(error.message, "error");
  }
}

// Guard shifts run Tuesday–Thursday, so their season periods come from those usage-plan entries.
function guardSeasonPeriods(plan) {
  const seen = new Map();
  for (const entry of plan?.entries ?? []) {
    if (entry.day < 2 || entry.day > 4) continue;
    for (const period of entry.periods ?? []) seen.set(`${period.from}/${period.to}`, period);
  }
  return [...seen.values()];
}

// Shows through the end of the current season, or the whole next season when between seasons.
function shiftWindow(today, plan) {
  const year = Number(today.slice(0, 4));
  const ends = [];
  for (const period of guardSeasonPeriods(plan)) {
    for (const startYear of [year - 1, year, year + 1]) {
      const endYear = period.from <= period.to ? startYear : startYear + 1;
      const end = `${endYear}-${period.to}`;
      if (end >= today) ends.push(end);
    }
  }
  const maxEnd = addDays(today, 365);
  const seasonEnd = ends.sort()[0];
  const until = seasonEnd ?? addDays(today, 89);
  return { from: today, to: until < maxEnd ? until : maxEnd };
}

async function loadShifts({ message } = {}) {
  const { from, to: until } = shiftWindow(todayIso(), state.usagePlan);
  for (const container of [elements.myShifts, elements.allShifts]) {
    container.replaceChildren(node("p", "loading", "Laster vaktliste …"));
  }
  try {
    const result = await apiRequest(`/api/shifts?from=${from}&to=${until}`);
    state.shifts = result.shifts;
    state.apiAvailable = true;
    renderShifts();
    renderHandover();
    renderSignoff();
    if (message) showNotice(message, "success");
  } catch (error) {
    if (isLoginRequired(error)) return;
    for (const container of [elements.myShifts, elements.allShifts]) {
      container.replaceChildren(node("p", "empty-state", error.message));
    }
    showNotice(error.message, "error");
  }
}

function addDays(value, days) {
  return new Date(dateFromIso(value).getTime() + days * 86400000).toISOString().slice(0, 10);
}

function shortDate(value) {
  return formatDate(value, { day: "2-digit", month: "2-digit" }).replace(/\.$/, "");
}

function currentWeekDates(today) {
  const monday = addDays(today, -((dayIndex(today) + 6) % 7));
  return Array.from({ length: 7 }, (_, offset) => addDays(monday, offset));
}

function renderDayPicker(today, selected) {
  elements.dayPicker.replaceChildren();
  for (const iso of currentWeekDates(today)) {
    const name = weekdayNames[dayIndex(iso)];
    const button = node("button", `day-option${iso === today ? " day-today" : ""}`);
    button.type = "button";
    button.dataset.date = iso;
    button.setAttribute("aria-pressed", String(iso === selected));
    button.setAttribute("aria-label", `${name} ${shortDate(iso)}${iso === today ? ", i dag" : ""}`);
    button.append(node("span", "day-name", name.slice(0, 3)), node("span", "day-date", shortDate(iso)));
    elements.dayPicker.append(button);
  }
}

function renderPlan() {
  const today = todayIso();
  const week = currentWeekDates(today);
  if (!week.includes(state.planDate)) state.planDate = today;
  const selected = state.planDate;
  const isToday = selected === today;
  const day = dayIndex(selected);
  const minutes = currentOsloMinutes();
  const humanDate = new Intl.DateTimeFormat("nb-NO", {
    timeZone: osloZone,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(dateFromIso(selected));
  const dayLabel = isToday ? "i dag" : `${weekdayNames[day]} ${shortDate(selected)}`;
  elements.todayLabel.textContent = humanDate.charAt(0).toLocaleUpperCase("nb-NO") + humanDate.slice(1);
  elements.planTitle.textContent = isToday ? "Dagens plan" : `Plan for ${weekdayNames[day]}`;
  elements.scheduleTitle.textContent = isToday ? "Videre i dag" : "Aktiviteter";
  elements.todaySchedule.setAttribute("aria-label", `Aktiviteter i gymsalen ${dayLabel}`);
  elements.nowPanel.hidden = !isToday;
  elements.currentTime.textContent = `Klokken ${new Intl.DateTimeFormat("nb-NO", { timeZone: osloZone, hour: "2-digit", minute: "2-digit" }).format(new Date())}`;
  elements.planDay.textContent = weekdayNames[day];
  elements.todaySchedule.replaceChildren();
  renderDayPicker(today, selected);

  const plan = state.usagePlan;
  if (!plan) {
    elements.currentActivity.textContent = "Dagens plan er ikke tilgjengelig.";
    elements.planWarning.textContent = "Den lokale ukeplanen kunne ikke lastes.";
    return;
  }
  const isCurrentPlan = selected >= plan.validFrom && selected <= plan.validTo;
  elements.planWarning.textContent = isCurrentPlan ? "" : `Ukeplan ${plan.schoolYear} gjelder ${formatDate(plan.validFrom)}–${formatDate(plan.validTo)}. Ny plan er ikke publisert.`;
  const closed = isCurrentPlan ? closedPeriod(selected) : null;
  const entries = isCurrentPlan && !closed
    ? plan.entries.filter(entry => entry.day === (day || 7) && isEntryActive(entry, selected)).sort((a, b) => a.start.localeCompare(b.start))
    : [];
  const now = isToday ? entries.find(entry => minuteOfDay(entry.start) <= minutes && minutes < minuteOfDay(entry.end)) : null;
  elements.currentActivity.textContent = now ? now.group : "Ingen aktivitet registrert nå.";
  if (!isCurrentPlan) elements.currentActivity.textContent = "Plan for denne datoen er ikke publisert.";
  if (closed) elements.currentActivity.textContent = `${closed.label} – ingen tilsynsvakt.`;

  if (entries.length === 0) {
    let message;
    if (closed) message = `${closed.label}: ingen tilsynsvakt ${dayLabel}.`;
    else if (!isCurrentPlan) message = "Denne datoen ligger utenfor den publiserte ukeplanen.";
    else if (day === 5) message = "Ingen aktiviteter i gymsalen på fredager.";
    else if (day === 0 || day === 6) message = "Ingen aktiviteter i gymsalen i helgen.";
    else message = `Ingen aktiviteter i gymsalen ${dayLabel}.`;
    elements.todaySchedule.append(node("li", "empty-state", message));
    return;
  }
  for (const entry of entries) {
    const item = node("li", `schedule-item${entry === now ? " schedule-current" : ""}`);
    const time = node("span", "schedule-time", `${entry.start}–${entry.end}`);
    const detail = node("div", "schedule-detail");
    detail.append(node("strong", "", entry.group));
    if (entry.contactId) {
      const contact = state.contacts.find(candidate => candidate.id === entry.contactId);
      if (contact) detail.append(node("span", "muted", contact.name));
    }
    item.append(time, detail);
    if (isToday) item.append(node("span", "schedule-status", entry === now ? "Nå" : minuteOfDay(entry.start) > minutes ? "Kommer" : "Ferdig"));
    elements.todaySchedule.append(item);
  }
}

function isEntryActive(entry, date) {
  if (!entry.periods?.length) return false;
  const monthDay = date.slice(5);
  return entry.periods.some(period => monthDay >= period.from && monthDay <= period.to);
}

function renderContacts() {
  elements.contactList.replaceChildren();
  if (!state.contacts.length) {
    elements.contactList.append(node("p", "empty-state", "Kontaktlisten er ikke tilgjengelig."));
    return;
  }
  for (const contact of state.contacts) {
    const item = node("article", "contact-row");
    const detail = node("div", "contact-detail");
    detail.append(node("p", "eyebrow", contact.group), node("h2", "", contact.name));
    const actions = node("div", "contact-actions");
    const phone = node("a", "contact-action", prettyPhone(contact.phone));
    phone.href = `tel:+47${contact.phone}`;
    phone.setAttribute("aria-label", `Ring ${contact.name}, ${prettyPhone(contact.phone)}`);
    actions.append(phone);
    if (contact.email) {
      const email = node("a", "contact-action contact-email", "E-post");
      email.href = `mailto:${contact.email}`;
      email.setAttribute("aria-label", `Send e-post til ${contact.name}`);
      actions.append(email);
    }
    item.append(detail, actions);
    elements.contactList.append(item);
  }
}

function renderShifts() {
  const guard = getSelectedGuard();
  const assigned = state.shifts.filter(shift => shift.status === "taken");
  const mine = guard ? assigned.filter(shift => shift.guard?.id === guard.id) : [];
  elements.myShifts.replaceChildren();
  elements.allShifts.replaceChildren();
  if (!guard) elements.myShifts.append(node("p", "empty-state", "Velg musikantens etternavn øverst for å se vaktene dine."));
  else if (!mine.length) elements.myShifts.append(node("p", "empty-state", "Du har ingen vakter i den viste perioden."));
  else for (const shift of mine) elements.myShifts.append(shiftCard(shift, true));

  if (!state.shifts.length) {
    elements.allShifts.append(node("p", "empty-state", "Ingen vakter i den viste perioden."));
    return;
  }
  elements.allShifts.append(weekTable());
}

function closedPeriod(date) {
  return state.usagePlan?.closed?.find(period => date >= period.from && date <= period.to);
}

function isoWeek(value) {
  const date = dateFromIso(value);
  const day = (date.getUTCDay() + 6) % 7;
  const monday = new Date(date.getTime() - day * 86400000);
  const thursday = new Date(monday.getTime() + 3 * 86400000);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return {
    week: Math.floor((thursday.getTime() - yearStart) / (7 * 86400000)) + 1,
    key: monday.toISOString().slice(0, 10),
    monday,
    thursday
  };
}

function weekTable() {
  const weeks = new Map();
  for (const shift of state.shifts) {
    const info = isoWeek(shift.date);
    if (!weeks.has(info.key)) weeks.set(info.key, { info, shifts: {} });
    weeks.get(info.key).shifts[dayIndex(shift.date)] = shift;
  }
  const lastDate = state.shifts.at(-1)?.date ?? "";
  for (const period of state.usagePlan?.closed ?? []) {
    for (let time = dateFromIso(period.from).getTime(); time <= dateFromIso(period.to).getTime(); time += 86400000) {
      const iso = new Date(time).toISOString().slice(0, 10);
      if (iso < todayIso() || iso > lastDate) continue;
      const info = isoWeek(iso);
      if (!weeks.has(info.key)) weeks.set(info.key, { info, shifts: {} });
    }
  }
  const sortedWeeks = [...weeks.values()].sort((a, b) => a.info.key.localeCompare(b.info.key));
  const days = [[1, "Mandag"], [2, "Tirsdag"], [3, "Onsdag"], [4, "Torsdag"]];
  const table = node("table", "week-table");
  table.append(node("caption", "sr-only", "Vaktliste per uke"));
  const head = node("tr");
  for (const label of ["Uke", "Dato", ...days.map(day => day[1])]) {
    const cell = node("th", "", label);
    cell.scope = "col";
    head.append(cell);
  }
  const thead = node("thead");
  thead.append(head);
  table.append(thead);
  const body = node("tbody");
  const currentWeek = isoWeek(todayIso()).key;
  const format = date => formatDate(date.toISOString().slice(0, 10), { day: "2-digit", month: "2-digit" });
  for (const { info, shifts } of sortedWeeks) {
    const row = node("tr", info.key === currentWeek ? "week-current" : "");
    const week = node("th", "", String(info.week));
    week.scope = "row";
    row.append(week, node("td", "week-dates", `${format(info.monday)} - ${format(info.thursday)}`));
    for (const [index] of days) {
      const shift = shifts[index];
      const cell = node("td");
      const closed = closedPeriod(new Date(info.monday.getTime() + (index - 1) * 86400000).toISOString().slice(0, 10));
      if (closed) {
        cell.className = "week-closed";
        cell.textContent = closed.label;
      } else if (index === 1) {
        cell.className = "week-board";
        cell.textContent = "Styrevakt";
      } else if (!shift) {
        cell.className = "week-none";
        cell.textContent = "Ingen vakt";
      } else if (shift.status === "open") {
        cell.className = "week-open";
        const signup = node("button", "button button-primary signup-inline", "Meld på");
        signup.type = "button";
        signup.setAttribute("aria-label", `Meld deg på vakten ${formatDate(shift.date)}`);
        signup.addEventListener("click", () => signUp(shift));
        cell.append(signup);
      } else {
        cell.textContent = shift.guard.name;
        if (shift.guard.id === state.selectedGuardId) cell.className = "week-mine";
      }
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
  const wrap = node("div", "week-table-wrap");
  wrap.tabIndex = 0;
  wrap.setAttribute("role", "region");
  wrap.setAttribute("aria-label", "Vaktliste per uke");
  wrap.append(table);
  return wrap;
}

function shiftCard(shift, mineOnly) {
  const card = node("article", `shift-card${shift.status === "open" ? " shift-open" : ""}`);
  const header = node("div", "shift-card-header");
  const date = node("div", "shift-date");
  date.append(node("strong", "", formatDate(shift.date)), node("span", "muted", weekdayNames[dayIndex(shift.date)]));
  header.append(date, node("span", `status-tag status-${shift.status}`, shift.status === "open" ? "Ledig" : "Påmeldt"));
  card.append(header);
  if (shift.guard) card.append(node("p", "shift-guard", shift.guard.name));
  if (shift.status === "open") {
    card.append(node("p", "muted", "Ingen tilsynsvakt er påmeldt."));
  } else {
    const actions = node("div", "shift-actions");
    actions.append(makeReplaceControl(shift));
    const cancel = node("button", "button button-danger", "Avmeld");
    cancel.type = "button";
    cancel.addEventListener("click", () => cancelShift(shift));
    actions.append(cancel);
    card.append(actions);
  }
  if (mineOnly && shift.guard) card.dataset.mine = "true";
  return card;
}

function makeReplaceControl(shift) {
  const form = node("form", "replace-form");
  const select = node("select", "guard-target");
  select.setAttribute("aria-label", `Ny tilsynsvakt for ${formatDate(shift.date)}`);
  const selectedId = shift.guard?.id;
  for (const guard of state.guardList) select.add(new Option(guard.name, String(guard.id), false, guard.id === selectedId));
  const button = node("button", "button button-secondary", "Endre vakt");
  button.type = "submit";
  form.append(select, button);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!selectedId) return;
    const targetId = Number(select.value);
    await mutateShift(`/api/shifts/${shift.date}`, {
      method: "PUT",
      body: JSON.stringify({ guardId: targetId, expectedGuardId: selectedId })
    }, "Vakten er endret.");
  });
  return form;
}

async function signUp(shift) {
  const guard = getSelectedGuard();
  if (!guard) {
    showNotice("Velg musikantens etternavn øverst før du melder deg på.", "error");
    return;
  }
  await mutateShift(`/api/shifts/${shift.date}/signup`, {
    method: "POST",
    body: JSON.stringify({ guardId: guard.id })
  }, "Du er meldt på vakten.");
}

async function cancelShift(shift) {
  if (!shift.guard) return;
  await mutateShift(`/api/shifts/${shift.date}?expectedGuardId=${shift.guard.id}`, { method: "DELETE" }, "Påmeldingen er avmeldt.");
}

async function mutateShift(path, options, successMessage) {
  clearNotice();
  if (!getSelectedGuard()) {
    showNotice("Velg musikantens etternavn øverst før du endrer vaktlisten.", "error");
    return;
  }
  try {
    await apiRequest(path, options);
    await loadShifts({ message: successMessage });
  } catch (error) {
    if (isLoginRequired(error)) return;
    if (error.status === 409) {
      const current = error.currentShift;
      const currentText = current
        ? ` Nå står vakten ${formatDate(current.date)} som ${current.status === "open" ? "ledig" : `påmeldt ${current.guard?.name ?? "en annen vakt"}`}.`
        : "";
      await loadShifts();
      showNotice(`${error.message}${currentText} Vaktlisten er oppdatert.`, "error");
      return;
    }
    showNotice(error.message, "error");
  }
}

function renderHandover() {
  const guard = getSelectedGuard();
  if (!guard) {
    elements.nextHandover.textContent = "Velg musikantens etternavn for å se neste vakt.";
    elements.rosterHandover.textContent = "Velg musikantens etternavn for å se overleveringen.";
    return;
  }
  const ownShifts = state.shifts.filter(shift => shift.guard?.id === guard.id).sort((a, b) => a.date.localeCompare(b.date));
  const nextOwn = ownShifts[0];
  const nextAfter = nextOwn
    ? state.shifts.find(shift => shift.date > nextOwn.date)
    : state.shifts.find(shift => shift.guard?.id !== guard.id && shift.status === "taken");
  const message = nextOwn
    ? nextAfter
      ? nextAfter.status === "taken"
        ? `Etter vakten ${formatDate(nextOwn.date)} leverer du permen til ${nextAfter.guard.name} (${formatDate(nextAfter.date)}).`
        : `Neste vakt etter ${formatDate(nextOwn.date)} er ${formatDate(nextAfter.date)} og er ledig. Ingen mottaker er påmeldt ennå.`
      : `Neste registrerte vakt etter ${formatDate(nextOwn.date)} er ikke påmeldt ennå. Se vaktlisten for oppdateringer.`
    : "Du har ingen kommende vakter påmeldt.";
  elements.nextHandover.textContent = message;
  elements.rosterHandover.textContent = message;
  renderShifts();
}

function todayChecklistState() {
  try {
    const stored = JSON.parse(localStorage.getItem(checklistStorageKey) || "{}");
    return stored[todayIso()] ?? [];
  } catch {
    return [];
  }
}

function saveChecklistState(done) {
  try {
    const stored = JSON.parse(localStorage.getItem(checklistStorageKey) || "{}");
    stored[todayIso()] = done;
    localStorage.setItem(checklistStorageKey, JSON.stringify(stored));
  } catch {
    showNotice("Nettleseren kunne ikke lagre sjekklisten lokalt.", "error");
  }
}

function todayShift() {
  return state.shifts.find(shift => shift.date === todayIso()) ?? null;
}

function renderSignoff() {
  const box = document.querySelector("#checklist-signoff");
  const shift = todayShift();
  const guard = getSelectedGuard();
  box.replaceChildren();
  box.classList.remove("is-signed");
  box.hidden = false;
  if (!shift || shift.status !== "taken") {
    box.append(node("p", "signoff-text", shift
      ? "Ingen er påmeldt dagens vakt ennå. Avslutning er bare mulig for den som har vakten i dag."
      : "Det er ingen vakt i dag. Avslutning er bare mulig på en vaktdag."));
    const idle = node("button", "button button-primary", "Avslutt vakten");
    idle.type = "button";
    idle.disabled = true;
    box.append(idle);
    return;
  }
  const own = Boolean(guard) && shift.guard.id === guard.id;
  const signed = shift.signedOffAt;
  const complete = todayChecklistState().length === checklist.length;
  if (signed) {
    box.classList.add("is-signed");
    const time = new Intl.DateTimeFormat("nb-NO", { timeZone: osloZone, hour: "2-digit", minute: "2-digit" }).format(new Date(signed));
    box.append(node("p", "signoff-text", `${shift.guard.name} avsluttet vakten kl. ${time}. Takk for innsatsen!`));
  } else {
    box.append(node("p", "signoff-text", !own
      ? `Dagens vakt er ${shift.guard.name}. Velg musikantens etternavn øverst for å avslutte vakten.`
      : complete ? "Alt er huket av. Du kan nå avslutte vakten." : "Huk av alle punktene for å kunne avslutte vakten."));
  }
  const button = node("button", `button ${signed ? "button-secondary" : "button-primary"}`, signed ? "Angre avslutning" : "Avslutt vakten");
  button.type = "button";
  button.disabled = !own || (!signed && !complete);
  button.addEventListener("click", () => signed
    ? mutateShift(`/api/shifts/${shift.date}/signoff?expectedGuardId=${guard.id}`, { method: "DELETE" }, "Avslutningen er angret.")
    : mutateShift(`/api/shifts/${shift.date}/signoff`, { method: "PUT", body: JSON.stringify({ guardId: guard.id }) }, "Vakten er avsluttet. Takk for innsatsen!"));
  box.append(button);
}

function renderChecklist() {
  const done = new Set(todayChecklistState());
  elements.checklistItems.replaceChildren();
  elements.checklistDate.textContent = `Fremdriften lagres bare på denne enheten for ${formatDate(todayIso())}.`;
  let groupName = "";
  checklist.forEach((item, index) => {
    if (item.group !== groupName) {
      groupName = item.group;
      elements.checklistItems.append(node("h2", "checklist-heading", groupName));
    }
    const label = node("label", `checklist-row${done.has(index) ? " is-done" : ""}`);
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = done.has(index);
    input.addEventListener("change", () => {
      if (input.checked) done.add(index);
      else done.delete(index);
      saveChecklistState([...done]);
      label.classList.toggle("is-done", input.checked);
      updateChecklistProgress(done.size);
      renderSignoff();
    });
    label.append(input, node("span", "", item.label));
    elements.checklistItems.append(label);
  });
  updateChecklistProgress(done.size);
  renderSignoff();
}

function updateChecklistProgress(count) {
  elements.checklistProgress.textContent = `${count} / ${checklist.length}`;
  elements.progressTrack.setAttribute("aria-valuemax", String(checklist.length));
  elements.progressTrack.setAttribute("aria-valuenow", String(count));
  elements.progressFill.style.width = `${count / checklist.length * 100}%`;
}

function setView() {
  clearNotice();
  const hash = location.hash.slice(1);
  const viewName = hash === "pamelding" ? "vaktliste" : hash || "plan";
  const allowed = ["plan", "vaktliste", "kontakter", "sjekkliste", "rapport"];
  const selected = allowed.includes(viewName) ? viewName : "plan";
  for (const view of document.querySelectorAll(".view")) view.hidden = view.id !== `view-${selected}`;
  for (const link of document.querySelectorAll(".main-nav a")) {
    if (link.dataset.view === selected) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}

function setupForms() {
  elements.dayPicker.addEventListener("click", event => {
    const button = event.target.closest("button[data-date]");
    if (!button) return;
    state.planDate = button.dataset.date;
    renderPlan();
    elements.dayPicker.querySelector(`[data-date="${state.planDate}"]`)?.focus();
  });

  elements.guardSelect.addEventListener("change", () => {
    state.selectedGuardId = Number(elements.guardSelect.value) || null;
    state.swapTarget = null;
    const guard = getSelectedGuard();
    if (guard) localStorage.setItem(guardStorageKey, JSON.stringify({ id: guard.id, name: guard.name }));
    else localStorage.removeItem(guardStorageKey);
    renderHandover();
    renderShifts();
    renderSignoff();
  });

  elements.swapForm.addEventListener("submit", async event => {
    event.preventDefault();
    const target = state.swapTarget;
    const guard = getSelectedGuard();
    if (!target || !guard || !elements.swapOwnShift.value) return;
    state.swapTarget = null;
    await mutateShift("/api/swap-requests", {
      method: "POST",
      body: JSON.stringify({ date: elements.swapOwnShift.value, targetDate: target.date, requesterGuardId: guard.id })
    }, `Forespørsel sendt til ${target.guard.name}. Byttet skjer når hen godkjenner i vaktlisten.`);
  });
  document.querySelector("#swap-cancel").addEventListener("click", () => {
    state.swapTarget = null;
    renderSwaps();
  });

  document.querySelector("#refresh-shifts").addEventListener("click", () => loadShifts());
  document.querySelector("#incident-form").addEventListener("submit", event => {
    event.preventDefault();
    const preview = elements.incidentPreview;
    preview.replaceChildren();
    preview.append(node("h2", "", "Utkast · ikke sendt"));
    preview.append(node("p", "", `Type: ${document.querySelector("#incident-type").value}`));
    preview.append(node("p", "", `Dato: ${formatDate(elements.incidentDate.value)}`));
    const notes = document.querySelector("#incident-notes").value.trim();
    if (notes) preview.append(node("p", "", `Beskrivelse: ${notes}`));
    preview.hidden = false;
  });
}

function setupLogin() {
  elements.loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    clearLoginError();
    const password = elements.loginPassword.value;
    if (!password.trim()) {
      showLoginError("Skriv inn passordet.");
      elements.loginPassword.focus();
      return;
    }
    const buttonText = elements.loginButton.textContent;
    elements.loginButton.disabled = true;
    elements.loginButton.textContent = "Logger inn …";
    try {
      const apiKey = await login(password);
      elements.loginPassword.value = "";
      try {
        localStorage.setItem(apiKeyStorageKey, apiKey);
      } catch {
        showLoginError("Nettleseren kunne ikke lagre innloggingen. Sjekk at lagring er tillatt.");
        return;
      }
      showLoggedIn();
      clearNotice();
      await loadApiData();
      renderPlan();
    } catch (error) {
      elements.loginPassword.value = "";
      showLoginError(error.message);
      elements.loginPassword.focus();
    } finally {
      elements.loginButton.disabled = false;
      elements.loginButton.textContent = buttonText;
    }
  });

  elements.logout.addEventListener("click", () => {
    try {
      localStorage.removeItem(apiKeyStorageKey);
      localStorage.removeItem(guardListCacheKey);
      localStorage.removeItem(guardStorageKey);
    } catch {
      // Ignore storage errors; requireLogin clears what it can.
    }
    requireLogin();
    showNotice("Du er logget ut.", "info");
  });
}

function setupOfflineSupport() {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

async function start() {
  const today = todayIso();
  elements.incidentDate.value = today;
  setupForms();
  setupLogin();
  renderChecklist();
  setView();
  window.addEventListener("hashchange", setView);
  setupOfflineSupport();
  await loadStaticData();
  if (!getApiKey()) {
    requireLogin();
    return;
  }
  showLoggedIn();
  await loadApiData();
  renderPlan();
}

start();