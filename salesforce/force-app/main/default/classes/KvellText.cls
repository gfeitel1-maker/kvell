/** Text cut to fit a field, never through half an emoji (SHOW-178). The same as the screens' lengthOf and clip. */
public inherited sharing class KvellText {
    /** How many characters, as Salesforce's fields count them. */
    public static Integer lengthOf(String text) {
        return text == null ? 0 : text.length();
    }

    /** The first max characters, never half an emoji. */
    public static String clip(String text, Integer max) {
        if (text == null || lengthOf(text) <= max) return text;
        return text.left(text.charAt(max - 1) >= 55296 && text.charAt(max - 1) <= 56319 ? max - 1 : max);
    }

    /** As abbreviate(max) does, counted the same way: past max, the first max - 3 characters and "...". */
    public static String shorten(String text, Integer max) {
        if (text == null || lengthOf(text) <= max) return text;
        return clip(text, max - 3) + '...';
    }
}
