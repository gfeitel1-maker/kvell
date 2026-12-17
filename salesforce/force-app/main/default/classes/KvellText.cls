/**
 * Text cut to fit a field, counted as Salesforce's fields count it: an emoji is one character, where
 * Apex's length(), left() and abbreviate() count it as two and can cut one in half, which Salesforce
 * then saves as a broken character (SHOW-178). The same as the screens' lengthOf and clip.
 */
public inherited sharing class KvellText {
    /** How many characters, an emoji as one. */
    public static Integer lengthOf(String text) {
        return text == null ? 0 : text.codePointCount(0, text.length());
    }

    /** The first max characters, never half an emoji. */
    public static String clip(String text, Integer max) {
        if (text == null || lengthOf(text) <= max) return text;
        return text.substring(0, text.offsetByCodePoints(0, max));
    }

    /** As abbreviate(max) does, counted the same way: past max, the first max - 3 characters and "...". */
    public static String shorten(String text, Integer max) {
        if (text == null || lengthOf(text) <= max) return text;
        return clip(text, max - 3) + '...';
    }
}
