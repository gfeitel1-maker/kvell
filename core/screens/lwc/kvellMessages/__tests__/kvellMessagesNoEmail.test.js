// MSG-800 to MSG-802 (D276, D277): the one shared piece for the ways to send, on a part that can't send email
// (Kvell on Cloudflare's own words, cloudflare/part.js).
import { BUILT_CHANNELS, canSendBy, channelFor, emailProblem, notAvailableLine, shownChannel, wayLabel, wayNote } from 'c/kvellMessages';

jest.mock('c/kvellPart', () => require('../../../../../cloudflare/part.js'));

test('MSG-800 the ways available are the part\'s own; every other is said in one set of words', () => {
    expect(BUILT_CHANNELS).toEqual(['copy']);
    expect([canSendBy('copy'), canSendBy('email'), canSendBy(null)]).toEqual([true, false, false]);
    expect(['email', 'copy', 'teams', 'constructor'].map(wayLabel)).toEqual(['Email (not available now)', 'Copy', 'Microsoft Teams (not available now)', 'constructor']);
    expect(notAvailableLine()).toBe("Email, Outlook, Vonage and Microsoft Teams aren't available now.");
    expect(notAvailableLine(['email'])).toBe("Email isn't available now.");
    expect(notAvailableLine([])).toBe('');
    expect(emailProblem({ channel: 'email' }, { name: 'Ana', email: 'a@example.invalid' }, { channels: ['email', 'copy'] })).toBe("Email isn't available now.");
});

test('MSG-801 a message kept by a way not available here is shown as Copy, and said so', () => {
    expect([shownChannel({ channel: 'email' }), shownChannel({ channel: 'copy' }), shownChannel({})]).toEqual(['copy', 'copy', 'copy']);
    expect(wayNote({ channel: 'email' })).toBe("It was set to go by Email, which isn't available now, so it goes by Copy.");
    expect([wayNote({ channel: 'copy' }), wayNote({})]).toEqual(['', 'It had no way to send set, so it goes by Copy.']);
});

test('MSG-802 a new message is never set to a way that can\'t send here: Copy, whatever the teacher or the center chose before', () => {
    const center = { channels: ['email', 'copy'], defaultChannel: 'email' };
    expect(channelFor({ email: 'a@example.invalid', preferredChannel: 'email' }, center)).toBe('copy');
    expect(channelFor({ email: 'a@example.invalid' }, center)).toBe('copy');
});
