# Facilitator guide: a real morning with a real admin

A 30-minute session in which an early childhood admin handles a made-up sick call in Kvell's
preview while you watch. You learn where the morning slows down, where they hesitate and what they
expected to find. You are testing Kvell, not the admin: say so, and mean it.

## The rule on data

Only invented data is used. The session runs on the preview's **demo center** (30 rooms, 95
teachers, every name made up). Nobody types a real teacher's, child's or family's name, and the notes
name the participant only as "Admin A", "Admin B". If the participant starts talking about real
people, steer back to the made-up center. Nothing they do is saved: the preview forgets everything on
reload.

## Before the day (15 minutes)

1. Build and serve the preview (`SKILL.md`, steps 1 and 2) on the laptop you will use. Open
   `http://localhost:5310/?center=demo` in a normal browser window, full screen, about 1440 pixels
   wide if you can.
2. Run the automated morning once on the demo center (`CENTERS=demo`), so you know the path,
   the rooms that go short and roughly what "done" looks like.
3. Print this guide's **notes sheet** (at the end), one per participant.
4. Have a clock with seconds (a phone stopwatch is fine) and a pen.
5. Reload the page just before the participant sits down, so the center is fresh.

## Consent (2 minutes, before anything else)

Read aloud, in your own words:

> "Thank you for helping. We're testing a program that helps plan teacher coverage, not testing you.
> Everything on the screen is made up: the center, the rooms, the teachers. Please don't type or
> mention any real staff or children. I'll take notes on paper about what you do and say; your name
> won't be in them. Can I time how long things take? If you'd like to stop at any point, just say so,
> and that's completely fine. Is that all right?"

Go on only after a clear yes. If you want to record the screen or audio, ask separately; a no to that
is fine and the session goes ahead without it.

## Setup with the participant (3 minutes)

- Let them look at the This week screen for up to a minute without a task. Ask: "What do you think this
  screen is telling you?" Write down what they say, word for word where you can.
- Don't explain the screens. If they ask what something does, answer: "What would you expect it to
  do?" You may explain only to get them unstuck after the two-minute rule below.

## The scenario (read aloud, then stay quiet)

> "It's a Monday, 6:40 in the morning. Your phone rings. It's Avery Brookfield, a lead teacher in
> Infants 1. Avery has a fever and won't be in today at all.
>
> Please do what you'd normally do in the first few minutes of the morning: get Avery's absence into
> the program, make sure every room is safely staffed for the whole day, let the teachers who are
> moving know, and print the day's plan for the front desk.
>
> Say out loud what you're thinking as you go, even if it seems obvious. Tell me when you think
> you're done."

Start the stopwatch when you finish reading.

## While they work (about 15 minutes)

Write the time (minutes:seconds) against each milestone on the sheet:

1. Found where to record the absence.
2. Absence saved.
3. Saw which rooms are now short.
4. First cover chosen.
5. Every room covered (or they stopped).
6. Messages sent.
7. Plan printed (the print dialog appears; they can cancel it).
8. They said they were done.

Watch for, and write down with the time:

- **Hesitations**: a pause of five seconds or more, the mouse wandering, scrolling up and down a list.
- **Wrong turns**: a screen opened and left without doing anything there.
- **Questions to the screen**: "Where is…?", "Can she…?", "Is he free?", "Did that save?"
- **Outside knowledge**: anything they needed that the screen didn't give: a phone number, whether
  someone can stay late, whether a break can move, who usually covers. These are the most valuable notes.
- **Words**: any word they misread, skipped or asked about ("grid", "under", "cover", "stretch").
- **Workarounds**: paper, a phone, another program, memory ("I'd just text Jordan").
- **Trust**: did they check the result somewhere else before believing it?

**The two-minute rule.** If they are stuck for two minutes, ask "What are you looking for?" If still
stuck after another minute, show them the next step, and mark the sheet "helped at…". Never help
sooner; a stuck moment is a finding.

Stop at 20 minutes on the clock even if they aren't done, and write where they got to.

## Questions afterwards (7 minutes)

Ask these in order, and write the answers down as close to their words as you can:

1. "On a real morning, how long would that have taken you, and how long does it take now?"
2. "What was the slowest part?"
3. "Was there a moment you weren't sure what to do next? Where?"
4. "When you chose who would cover, what did you want to know about each teacher that you couldn't see?"
5. "Was there anything you'd have to do outside the program: a call, a text, a note on paper?"
6. "Did any word on the screen mean something different from what you expected?"
7. "Would you trust the printed plan at the front desk? What's missing from it, or extra?"
8. "If you could change one thing before using this on a real morning, what would it be?"
9. "Anything else you'd like to tell us?"

Thank them. Reload the page before the next participant.

## Afterwards (10 minutes, on your own)

- Type the sheet up the same day, as "Admin A" with the date. No real names, of anyone.
- For each finding, note the screen it happened on and how long it cost (from your times).
- Put findings next to the automated morning's GAP lines for the demo center: the same finding from
  both is the strongest evidence; a finding only a person hit is the most important to look at.
- Send the notes to whoever decides product direction. Findings that need a decision go to
  `wiki/open-questions.md`, never straight into `wiki/decisions.md`.

## Notes sheet

```
Session: Admin ___      Date: __________      Center: demo      Window width: ______
Consent to be timed: yes / no       Screen recording: yes / no / not asked

First look at This week ("what is this screen telling you?"):
______________________________________________________________________________

Milestones (mm:ss)
1 Found where to record the absence ______     5 Every room covered ______
2 Absence saved ______                          6 Messages sent ______
3 Saw which rooms are short ______             7 Plan printed ______
4 First cover chosen ______                     8 Said done ______
Helped at: ______ (what with: ______________________________)

Time | Screen | What happened (hesitation, wrong turn, question, outside knowledge, word, workaround)
_____|________|____________________________________________________________________________
_____|________|____________________________________________________________________________
_____|________|____________________________________________________________________________
_____|________|____________________________________________________________________________
_____|________|____________________________________________________________________________
_____|________|____________________________________________________________________________

Answers afterwards
1 Time then / now: ___________________________________________________________
2 Slowest part: ______________________________________________________________
3 Unsure where: ______________________________________________________________
4 Wanted to know about teachers: _____________________________________________
5 Outside the program: _______________________________________________________
6 Words: _____________________________________________________________________
7 Printed plan: ______________________________________________________________
8 One change: ________________________________________________________________
9 Anything else: _____________________________________________________________
```
