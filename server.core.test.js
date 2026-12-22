const {
  formatTime,
  oscArgToString,
  normalizeMidiName,
  parseAconnectInputs,
  findMidiInputName,
  isAconnectInputSubscribed,
  createMtcAssembler,
  parseColor,
  readableTextColor,
  decodeMtcFromNibbles
} = require("./lib/core");

function buildNibbles({ hours = 0, minutes = 0, seconds = 0, frames = 0, rateCode = 0 } = {}) {
  return [
    frames & 0x0f,
    (frames >> 4) & 0x01,
    seconds & 0x0f,
    (seconds >> 4) & 0x03,
    minutes & 0x0f,
    (minutes >> 4) & 0x03,
    hours & 0x0f,
    ((rateCode & 0x03) << 1) | ((hours >> 4) & 0x01)
  ];
}

describe("formatTime", () => {
  test("formatiert Sekunden als m:ss", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(9)).toBe("0:09");
    expect(formatTime(65)).toBe("1:05");
    expect(formatTime(600)).toBe("10:00");
  });
});

describe("oscArgToString", () => {
  test("nimmt OSC-Arg mit value", () => {
    expect(oscArgToString({ value: "Hallo" })).toBe("Hallo");
  });

  test("nimmt Rohwert und behandelt null/undefined", () => {
    expect(oscArgToString("gelb")).toBe("gelb");
    expect(oscArgToString(null)).toBe("");
    expect(oscArgToString(undefined)).toBe("");
  });
});

describe("normalizeMidiName", () => {
  test("trimmt und verdichtet Whitespace", () => {
    expect(normalizeMidiName("  IAC   Bus  1  ")).toBe("IAC Bus 1");
  });

  test("leere Eingaben werden zu leerem String", () => {
    expect(normalizeMidiName("")).toBe("");
    expect(normalizeMidiName(null)).toBe("");
  });
});

describe("parseAconnectInputs", () => {
  test("parst typische aconnect -i Ausgabe", () => {
    const output = `
client 14: 'Midi Through' [type=kernel]
    0 'Midi Through Port-0'
client 28: 'CH345' [type=kernel]
    0 'CH345 MIDI 1'
`;
    expect(parseAconnectInputs(output)).toEqual([
      "Midi Through:Midi Through Port-0 14:0",
      "CH345:CH345 MIDI 1 28:0"
    ]);
  });

  test("leere/kaputte Ausgabe liefert []", () => {
    expect(parseAconnectInputs("")).toEqual([]);
    expect(parseAconnectInputs(null)).toEqual([]);
  });
});

describe("decodeMtcFromNibbles", () => {
  test("decodiert gültige Zeit ohne Frames", () => {
    const nibbles = buildNibbles({ hours: 1, minutes: 12, seconds: 45, frames: 12 });
    expect(decodeMtcFromNibbles(nibbles, { showFrames: false })).toBe("01:12:45");
  });

  test("decodiert mit Frames", () => {
    const nibbles = buildNibbles({ hours: 1, minutes: 12, seconds: 45, frames: 12 });
    expect(decodeMtcFromNibbles(nibbles, { showFrames: true })).toBe("01:12:45:12");
  });

  test("verwirft ungültige Minuten (Edge Case)", () => {
    const badMinutes = buildNibbles({ hours: 0, minutes: 63, seconds: 0, frames: 0 });
    expect(decodeMtcFromNibbles(badMinutes, { showFrames: false })).toBeNull();
  });

  test("verwirft ungültige Stunden (Edge Case)", () => {
    const badHours = buildNibbles({ hours: 24, minutes: 0, seconds: 0, frames: 0 });
    expect(decodeMtcFromNibbles(badHours, { showFrames: false })).toBeNull();
  });
});

describe("findMidiInputName", () => {
  const wanted = "CH345:CH345 MIDI 1 28:0";

  test("bevorzugt den exakten Namen", () => {
    expect(findMidiInputName(["CH345:CH345 MIDI 1 24:0", wanted], wanted)).toBe(wanted);
  });

  test("findet das Gerät trotz geänderter ALSA-Nummer", () => {
    expect(findMidiInputName(["CH345:CH345 MIDI 1 32:0"], wanted)).toBe("CH345:CH345 MIDI 1 32:0");
  });

  test("rät nicht bei mehreren Treffern oder fehlendem Gerät", () => {
    expect(findMidiInputName(["CH345:CH345 MIDI 1 24:0", "CH345:CH345 MIDI 1 32:0"], wanted)).toBeNull();
    expect(findMidiInputName([], wanted)).toBeNull();
    expect(findMidiInputName(["IAC-Treiber Bus 2"], "IAC-Treiber Bus 1")).toBeNull();
  });
});

describe("isAconnectInputSubscribed", () => {
  const output = `
client 14: 'Midi Through' [type=kernel]
    0 'Midi Through Port-0'
client 28: 'CH345' [type=kernel,card=3]
    0 'CH345 MIDI 1    '
\tConnecting To: 128:0[real:0]
`;

  test("erkennt gelesene und freie Ports", () => {
    expect(isAconnectInputSubscribed(output, "CH345:CH345 MIDI 1 28:0")).toBe(true);
    expect(isAconnectInputSubscribed(output, "Midi Through:Midi Through Port-0 14:0")).toBe(false);
  });

  test("Zusatzzeilen stören die Geräteliste nicht", () => {
    expect(parseAconnectInputs(output)).toHaveLength(2);
  });
});

describe("createMtcAssembler", () => {
  const feed = (push, nibbles) => nibbles.map((value, type) => push(type, value));

  test("liefert nur vollständige Zeiten, auch beim Wechsel von 15 auf 16", () => {
    const push = createMtcAssembler();
    const results = [15, 16].flatMap((seconds) => feed(push, buildNibbles({ seconds })));
    const times = results.filter(Boolean).map((n) => decodeMtcFromNibbles(n));
    expect(times).toEqual(["00:00:15", "00:00:16"]);
  });

  test("verwirft unvollständige Folgen und fängt sich wieder", () => {
    const push = createMtcAssembler();
    expect(feed(push, buildNibbles({ seconds: 5 })).slice(0, 4)).toEqual([null, null, null, null]);
    push(0, 1);
    push(2, 1);
    expect(push(7, 0)).toBeNull();
    expect(feed(push, buildNibbles({ seconds: 6 }))[7]).toEqual(buildNibbles({ seconds: 6 }));
  });
});

describe("parseColor", () => {
  test("nimmt Farbnamen und HEX-Werte", () => {
    expect(parseColor(" Blue ")).toBe("#0000ff");
    expect(parseColor("pink")).toBe("#ffc0cb");
    expect(parseColor("purple")).toBe("#800080");
    expect(parseColor("#FFCC00")).toBe("#ffcc00");
    expect(parseColor("#fc0")).toBe("#ffcc00");
  });

  test("leere und ungültige Werte ergeben null", () => {
    for (const value of ["", null, undefined, "gelbb", "#12", "ffcc00", "constructor"]) {
      expect(parseColor(value)).toBeNull();
    }
  });
});

describe("readableTextColor", () => {
  test("wählt hell auf dunkel und dunkel auf hell", () => {
    expect(readableTextColor("#003366")).toBe("#ffffff");
    expect(readableTextColor("#0000ff")).toBe("#ffffff");
    expect(readableTextColor("#ffff00")).toBe("#000000");
    expect(readableTextColor("#ffffff")).toBe("#000000");
  });
});
