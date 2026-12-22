# Engine benchmarks

`npm run -s bench` (`scripts/engineering/bench.js`) times the rules on three synthetic centers, one
job at a time, and prints one JSON line per measure. Each time is the middle of three runs.

- **Cold:** a data set the rules haven't seen (the rules themselves already loaded and warmed by one run first), as when a screen first shows new records.
- **Warm:** the same data set asked again. The screens keep an answer per data set until it changes.

| Center | Rooms | People | Each day of December |
| --- | --- | --- | --- |
| small | 6 | 14 | 3 people out, a float covers one (where there are floats) |
| medium | 30 | 95 | as above |
| large | 60 | 140 | as above |

Run it on a quiet machine. On the shared development Mac, run nothing else heavy at the same time.

**On GitHub (T6).** Every pull request and every push to main runs it after the tests. GitHub's machines are not this Mac,
so no time there is compared with the tables below. Instead each run times two yardsticks itself, by
turns with the call they measure (five times each, the middle taken): every day of the period planned,
and one usual day. It fails when, on the medium or large center, a
pay period's hours take more than 1.4 times the days planned (0.8 now, 1.9 before T8b) or everyone's
usual hours more than 10 times one usual day (1.2 now, 39 to 60 before T8a). The times are in the
job's log.

## Results

Milliseconds, the middle of three runs; Node 26 in Jest's page, on the development Mac.

| Measure | small | medium | large | Ticket |
| --- | --- | --- | --- | --- |
| Hours for a 31-day pay period, cold | 58 | 345 | 548 | T1 baseline |
| Hours for a 31-day pay period, warm | 0.2 | 0.9 | 0.9 | T1 baseline |
| Every teacher's usual hours on a day, cold | 2.7 | 105 | 237 | T1 baseline |
| Every teacher's usual hours on a day, warm | 0.1 | 0.2 | 0.3 | T1 baseline |
| Every teacher's usual hours on a day, cold | 0.6 | 3.1 | 4.4 | T8a: one question for everyone |
| Every teacher's usual hours on a day, warm | 0.1 | 0.3 | 0.4 | T8a |
| Hours for a 31-day pay period, cold | 58 | 348 | 551 | T8a (unchanged; T8b next) |
| Hours for a 31-day pay period, cold | 24 | 144 | 215 | T8b: no public plan for hours; records sorted without copying |
| Hours for a 31-day pay period, warm | 0.2 | 0.6 | 1.0 | T8b |
| Every teacher's usual hours on a day, cold | 0.5 | 2.4 | 3.5 | T8b |
| A day planned (any coverage screen), cold | 2.2 | 9.3 | 14.4 | before T8b (probe, middle of five) |
| A day planned (any coverage screen), cold | 2.0 | 8.6 | 13.4 | T8b |
| The usual day, cold | 0.7 | 2.9 | 4.3 | before T8b (probe, middle of five) |
| The usual day, cold | 0.6 | 2.3 | 3.3 | T8b |
| Hours for a 31-day pay period, cold | 24 | 143 | 213 | T12 (unchanged) |
| Who could stand in, a teacher with two shifts, cold | | | 62.5 | before T12 (probe, middle of five) |
| Who could stand in, a teacher with two shifts, cold | | | 39.6 | T12: the day worked out once |
| Who could stand in, a teacher with one shift, cold | | | 30 | T12 (31 before; probe) |

- Rules WebAssembly (`kvellRules.resource`): 434,757 bytes (T1 baseline); 435,440 with T4's lost
  breaks; 437,242 with T8a's question for everyone; 440,958 with T8b (+1.4% since the baseline);
  445,010 with T12 (+2.4%).
- Peak memory of the whole benchmark run, Jest included, measured from outside with
  `/usr/bin/time -l npm run -s bench` (maximum resident set size): about 270 MB (T1 baseline); about
  268 MB with T8a; about 272 MB with T8b.
