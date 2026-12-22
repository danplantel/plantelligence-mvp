import { describe, expect, it } from "vitest";
import { isPastMeeting, meetingStatusLabel } from "@/lib/meetings/meeting-status";
import { todayScheduleDayKey } from "@/lib/date";

describe("meetingStatusLabel", () => {
  it("collapses the stored lifecycle onto the dashboard labels", () => {
    expect(meetingStatusLabel({ status: "Scheduled", date: "2999-01-01" })).toBe("Upcoming");
    expect(meetingStatusLabel({ status: "Confirmed", date: "2999-01-01" })).toBe("Upcoming");
    expect(meetingStatusLabel({ status: "In Progress", date: "2999-01-01" })).toBe("Upcoming");
    expect(meetingStatusLabel({ status: "Completed", date: "2999-01-01" })).toBe("Past");
    expect(meetingStatusLabel({ status: "Cancelled", date: "2999-01-01" })).toBe("Past");
    expect(meetingStatusLabel({ status: "Canceled", date: "2999-01-01" })).toBe("Past");
    expect(meetingStatusLabel({ status: "Draft", date: "2999-01-01" })).toBe("Draft");
  });

  it("treats a meeting whose day has passed as Past even when it still says Upcoming", () => {
    expect(meetingStatusLabel({ status: "Upcoming", date: "2000-01-01" })).toBe("Past");
    expect(meetingStatusLabel({ status: "Scheduled", date: "2000-01-01" })).toBe("Past");
  });

  it("keeps same-day and future Upcoming meetings upcoming", () => {
    expect(meetingStatusLabel({ status: "Upcoming", date: todayScheduleDayKey() })).toBe("Upcoming");
    expect(meetingStatusLabel({ status: "Upcoming", date: "2999-01-01" })).toBe("Upcoming");
  });

  it("leaves a past-dated draft a draft", () => {
    expect(meetingStatusLabel({ status: "Draft", date: "2000-01-01" })).toBe("Draft");
  });

  it("maps a blank or unknown stored status by its date instead of dropping the row", () => {
    expect(meetingStatusLabel({ status: "", date: "2999-01-01" })).toBe("Upcoming");
    expect(meetingStatusLabel({ status: null, date: "2999-01-01" })).toBe("Upcoming");
    expect(meetingStatusLabel({ status: "Something New", date: "2999-01-01" })).toBe("Upcoming");
    expect(meetingStatusLabel({ status: "", date: "2000-01-01" })).toBe("Past");
  });

  it("knows which meetings cannot seed a flyer", () => {
    expect(isPastMeeting({ status: "Completed", date: "2999-01-01" })).toBe(true);
    expect(isPastMeeting({ status: "Upcoming", date: "2000-01-01" })).toBe(true);
    expect(isPastMeeting({ status: "Upcoming", date: "2999-01-01" })).toBe(false);
    expect(isPastMeeting({ status: "Draft", date: "2999-01-01" })).toBe(false);
  });
});
