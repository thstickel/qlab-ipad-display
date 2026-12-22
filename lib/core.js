function oscArgToString(a) {
  if (a == null) return "";
  return String(a.value ?? a);
}

function normalizeMidiName(name) {
  return String(name || "").replace(/\s+/g, " ").trim();
}

function formatTime(totalSeconds) {
  const min = Math.floor(totalSeconds / 60);
  const sec = totalSeconds % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

function parseAconnectInputs(output) {
  const inputs = [];
  let currentClientName = "";
  let currentClientId = "";

  const lines = String(output || "").split(/\r?\n/);

  for (const line of lines) {
    const clientMatch = line.match(/^client\s+(\d+):\s+'([^']+)'/);
    if (clientMatch) {
      currentClientId = clientMatch[1];
      currentClientName = normalizeMidiName(clientMatch[2]);
      continue;
    }

    const portMatch = line.match(/^\s*(\d+)\s+'([^']+)'/);
    if (portMatch && currentClientName && currentClientId) {
      const portId = portMatch[1];
      const portName = normalizeMidiName(portMatch[2]);
      const clientName = normalizeMidiName(currentClientName);

      inputs.push(normalizeMidiName(`${clientName}:${portName} ${currentClientId}:${portId}`));
    }
  }

  return inputs;
}

// Sucht den konfigurierten MIDI-Input in der Geräteliste.
// ALSA hängt "client:port" an den Namen (z.B. "CH345:CH345 MIDI 1 28:0"). Diese
// Nummer kann sich nach dem Wiedereinstecken ändern, daher wird sie als Fallback
// ignoriert, sofern der Treffer eindeutig ist.
function findMidiInputName(inputs, wantedName) {
  if (!wantedName) return null;
  if (inputs.includes(wantedName)) return wantedName;

  const withoutId = (name) => normalizeMidiName(name).replace(/ \d+:\d+$/, "");
  if (withoutId(wantedName) === normalizeMidiName(wantedName)) return null;

  const matches = inputs.filter((name) => withoutId(name) === withoutId(wantedName));
  return matches.length === 1 ? matches[0] : null;
}

// Prüft in der Ausgabe von "aconnect -i -l", ob der Port mit der Adresse am
// Namensende (z.B. "28:0") gerade von einem Programm gelesen wird.
function isAconnectInputSubscribed(output, inputName) {
  const address = String(inputName || "").match(/(\d+):(\d+)$/);
  if (!address) return false;

  let clientId = "";
  let portId = "";

  for (const line of String(output || "").split(/\r?\n/)) {
    const clientMatch = line.match(/^client\s+(\d+):/);
    if (clientMatch) {
      clientId = clientMatch[1];
      portId = "";
      continue;
    }

    const portMatch = line.match(/^\s*(\d+)\s+'/);
    if (portMatch) {
      portId = portMatch[1];
      continue;
    }

    if (clientId === address[1] && portId === address[2] && /^\s*Connecting To:/.test(line)) {
      return true;
    }
  }

  return false;
}

// Sammelt MTC Quarter Frames und liefert die 8 Nibbles erst, wenn sie vollständig
// und in der richtigen Reihenfolge (0-7) angekommen sind. Sonst null.
function createMtcAssembler() {
  let nibbles = [];

  return function push(type, value) {
    if (type === 0) nibbles = [];

    if (type !== nibbles.length) {
      nibbles = [];
      return null;
    }

    nibbles.push(value);
    if (nibbles.length < 8) return null;

    const complete = nibbles;
    nibbles = [];
    return complete;
  };
}

function decodeMtcFromNibbles(nibbles, options = {}) {
  const frames = (nibbles[1] << 4) | nibbles[0];
  const seconds = (nibbles[3] << 4) | nibbles[2];
  const minutes = (nibbles[5] << 4) | nibbles[4];

  const hoursLow = nibbles[6];
  const hoursHighAndRate = nibbles[7];
  const hoursHigh = hoursHighAndRate & 0x01;
  const hours = (hoursHigh << 4) | hoursLow;

  if (hours > 23 || minutes > 59 || seconds > 59 || frames > 99) {
    return null;
  }

  const simple = [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0")
  ].join(":");

  if (!options.showFrames) {
    return simple;
  }

  return `${simple}:${String(frames).padStart(2, "0")}`;
}

const COLOR_NAMES = {
  white: "#ffffff",
  yellow: "#ffff00",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  orange: "#ffa500",
  cyan: "#00ffff",
  magenta: "#ff00ff",
  black: "#000000"
};

// Wandelt Farbnamen und HEX-Werte (#rgb, #rrggbb) in "#rrggbb" um.
// Leere oder ungültige Angaben ergeben null.
function parseColor(value) {
  const color = String(value ?? "").trim().toLowerCase();

  if (Object.hasOwn(COLOR_NAMES, color)) return COLOR_NAMES[color];
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  if (/^#[0-9a-f]{3}$/.test(color)) return color.replace(/[0-9a-f]/g, "$&$&");
  return null;
}

// Liefert Schwarz oder Weiß, je nachdem was auf "#rrggbb" besser lesbar ist.
function readableTextColor(background) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(background.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  return luminance > 0.179 ? "#000000" : "#ffffff";
}

module.exports = {
  parseColor,
  readableTextColor,
  oscArgToString,
  normalizeMidiName,
  formatTime,
  parseAconnectInputs,
  findMidiInputName,
  isAconnectInputSubscribed,
  createMtcAssembler,
  decodeMtcFromNibbles
};
