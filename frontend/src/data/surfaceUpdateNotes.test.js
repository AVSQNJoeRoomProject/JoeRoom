import { SURFACE_UPDATE_NOTES } from "./surfaceUpdateNotes";

describe("SURFACE_UPDATE_NOTES", () => {
  it("ships no more than four dated entries in newest-first order", () => {
    expect(SURFACE_UPDATE_NOTES.length).toBeGreaterThan(0);
    expect(SURFACE_UPDATE_NOTES.length).toBeLessThanOrEqual(4);

    SURFACE_UPDATE_NOTES.forEach((entry, index) => {
      expect(entry.releasedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.bullets.length).toBeGreaterThan(0);
      entry.bullets.forEach((bullet) => expect(bullet.trim().length).toBeGreaterThan(0));
      if (index > 0) {
        expect(entry.releasedOn <= SURFACE_UPDATE_NOTES[index - 1].releasedOn).toBe(true);
      }
    });
  });
});
