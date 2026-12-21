//! Sorting as the rules sort: stable, and step for step as the browsers' own sort for the short lists
//! the rules sort (fewer than 64 items), so that even an order that isn't consistent (ids that are
//! numbers beside ids that are text) gives the same list in every part. Longer lists are merged in
//! halves, which gives the same answer for every consistent order. Never panics, whatever the order says.

use std::cmp::Ordering;

use crate::value::{Value, compare_text};

/// Sorts `items` by `order`, which says whether its first item comes before (Less) the second.
pub fn sort_by<T: Clone>(items: &mut [T], mut order: impl FnMut(&T, &T) -> Ordering) {
    let n = items.len();
    if n < 2 {
        return;
    }
    if n < 64 {
        let run = make_run(items, &mut order);
        insertion_sort(items, run, &mut order);
    } else {
        // T8b: the merges move places in the list, not the items, so a long item (a record with its
        // text key) is never copied; the same comparisons in the same order give the same list.
        let mut at: Vec<usize> = (0..n).collect();
        merge_places(&mut at, &mut |a, b| order(&items[a], &items[b]));
        let sorted: Vec<T> = at.iter().map(|&i| items[i].clone()).collect();
        items.clone_from_slice(&sorted);
    }
}

/// `sort_by` comparing a key worked out once per item, not once per comparison (Q10): the same
/// comparisons in the same order, so the same list, without reading each item again every time.
pub fn sort_by_keys<T: Clone, K>(
    items: &mut [T],
    key: impl FnMut(&T) -> K,
    mut order: impl FnMut(&K, &K) -> Ordering,
) {
    let keys: Vec<K> = items.iter().map(key).collect();
    let mut at: Vec<usize> = (0..items.len()).collect();
    sort_by(&mut at, |&a, &b| order(&keys[a], &keys[b]));
    let sorted: Vec<T> = at.iter().map(|&i| items[i].clone()).collect();
    items.clone_from_slice(&sorted);
}

/// The run at the start already in order (one strictly falling is turned round), as the browsers find it.
fn make_run<T>(a: &mut [T], order: &mut impl FnMut(&T, &T) -> Ordering) -> usize {
    let mut run = 2;
    let falling = order(&a[1], &a[0]) == Ordering::Less;
    for i in 2..a.len() {
        let o = order(&a[i], &a[i - 1]);
        if falling {
            if o != Ordering::Less {
                break;
            }
        } else if o == Ordering::Less {
            break;
        }
        run += 1;
    }
    if falling {
        a[..run].reverse();
    }
    run
}

fn insertion_sort<T: Clone>(a: &mut [T], start: usize, order: &mut impl FnMut(&T, &T) -> Ordering) {
    for i in start..a.len() {
        let pivot = a[i].clone();
        let (mut left, mut right) = (0, i);
        while left < right {
            let mid = left + ((right - left) >> 1);
            if order(&pivot, &a[mid]) == Ordering::Less {
                right = mid;
            } else {
                left = mid + 1;
            }
        }
        a[left..=i].rotate_right(1);
        a[left] = pivot;
    }
}

/// The merge sort in halves, of places in a list: one copy of the code whatever is sorted (T8b).
fn merge_places(a: &mut [usize], order: &mut dyn FnMut(usize, usize) -> Ordering) {
    let n = a.len();
    if n < 2 {
        return;
    }
    let mid = n / 2;
    merge_places(&mut a[..mid], order);
    merge_places(&mut a[mid..], order);
    let left = a[..mid].to_vec();
    let right = a[mid..].to_vec();
    let (mut i, mut j, mut k) = (0, 0, 0);
    while i < left.len() && j < right.len() {
        if order(right[j], left[i]) == Ordering::Less {
            a[k] = right[j];
            j += 1;
        } else {
            a[k] = left[i];
            i += 1;
        }
        k += 1;
    }
    for x in left[i..].iter().chain(&right[j..]) {
        a[k] = *x;
        k += 1;
    }
}

/// A list of values sorted by `order`, missing values last and never compared (as the rules' sort does).
pub fn sort_values(items: &[Value], order: impl FnMut(&Value, &Value) -> Ordering) -> Vec<Value> {
    let mut present: Vec<Value> = items
        .iter()
        .filter(|v| !v.is_undefined())
        .cloned()
        .collect();
    let missing = items.len() - present.len();
    sort_by(&mut present, order);
    present.extend(std::iter::repeat_n(Value::Undefined, missing));
    present
}

/// A list of values in text order, missing values last: the rules' plain sort.
pub fn sort_as_text(items: &[Value]) -> Vec<Value> {
    sort_values(items, |a, b| compare_text(&a.to_text(), &b.to_text()))
}

/// The rules' order for two keys: before when less, after when greater, else level (values that can't
/// be compared included).
pub fn by_key(a: &Value, b: &Value) -> Ordering {
    if a.lt(b) {
        Ordering::Less
    } else if b.lt(a) {
        Ordering::Greater
    } else {
        Ordering::Equal
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorting_is_stable_and_puts_missing_values_last() {
        let items = vec![
            Value::from("b"),
            Value::Undefined,
            Value::from("a"),
            Value::from(10.0),
            Value::from(9.0),
        ];
        let out = sort_as_text(&items);
        let texts: Vec<String> = out.iter().map(|v| v.to_text()).collect();
        assert_eq!(texts, ["10", "9", "a", "b", "undefined"]);
        let mut long: Vec<(i32, i32)> = (0..200).map(|i| (i % 7, i)).collect();
        sort_by(&mut long, |a, b| a.0.cmp(&b.0));
        assert!(
            long.windows(2)
                .all(|w| w[0].0 < w[1].0 || (w[0].0 == w[1].0 && w[0].1 < w[1].1))
        );
    }
}
