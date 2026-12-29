import type { PlaceStretch, CoverageOpening, PlannedPlace } from 'kvell/types';

type Person = NonNullable<PlannedPlace['staffNames']>[number];
type Accepts<T, Example extends T> = Example;
type Rejects<T extends false> = T;
type Named = { name: 'Alex' };
type Interval = { roomId: 'west', start: '23:00', end: '25:00' };

type LocalCard = Accepts<Person, Named & { id: '42' }>;
type SharedCard = Accepts<Person, Named>;
type MissingName = Rejects<{ id: '42' } extends Person ? true : false>;
type StartOnCard = Rejects<(Named & { start: string }) extends Person ? true : false>;
type EndOnCard = Rejects<(Named & { end: string }) extends Person ? true : false>;
type NoteOnCard = Rejects<(Named & { note: string }) extends Person ? true : false>;
type DutyOnCard = Rejects<(Named & { duty: string }) extends Person ? true : false>;
type StatusOnCard = Rejects<(Named & { status: string }) extends Person ? true : false>;

type Overnight = Accepts<PlaceStretch, Interval>;
type TwoNeeded = Accepts<CoverageOpening, Interval & { short: 2 }>;
type MissingRoom = Rejects<Omit<Interval, 'roomId'> extends PlaceStretch ? true : false>;
type MissingStart = Rejects<Omit<Interval, 'start'> extends PlaceStretch ? true : false>;
type MissingEnd = Rejects<Omit<Interval, 'end'> extends PlaceStretch ? true : false>;
type MissingCount = Rejects<Interval extends CoverageOpening ? true : false>;
