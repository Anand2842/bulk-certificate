import { describe, expect, it } from "vitest";
import { matchPrintColumn, validatePrintRoster } from "./print-roster";

describe("print roster validation", () => {
  it("keeps leading zero IDs and flags invalid rows in a 500-row roster", () => {
    const rows = Array.from({ length: 500 }, (_, index) => ({
      "Registration ID": String(index).padStart(4, "0"),
      "Attendee name": "Sample Attendee " + index,
      Email: "name" + index + "@example.test",
    }));
    rows[0]["Attendee name"] = "Alexandria Catherine Montgomery-Rodriguez de la Cruz";
    rows[1]["Attendee name"] = rows[0]["Attendee name"];
    rows[2]["Attendee name"] = " ";
    rows[3]["Registration ID"] = "0001";
    rows[4].Email = "Invalid email";
    const headers = Object.keys(rows[0]);
    const result = validatePrintRoster(rows, {
      id: matchPrintColumn(headers, "id"), name: matchPrintColumn(headers, "name"), email: matchPrintColumn(headers, "email"),
    });
    expect(result.issues).toEqual([
      { row: 3, message: "Missing or invalid name" },
      { row: 4, message: "Duplicate attendee ID" },
      { row: 5, message: "Invalid email" },
    ]);
    expect(result.attendees).toHaveLength(497);
    expect(result.attendees[0]).toEqual({ attendee_id: "0000", recipient_name: rows[0]["Attendee name"] });
    expect(result.attendees[1]).toEqual({ attendee_id: "0001", recipient_name: rows[0]["Attendee name"] });
  });
});

