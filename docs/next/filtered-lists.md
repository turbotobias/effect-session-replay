# Filtered lists: the words for the next release

## Changes

**A filtered list of visits asks the bucket far less often.** A page the filter left one row short went on a visit at a time, up to
951 listings one after another for one page of 50. It now asks for twice as many each time the filter leaves something out: five
listings go through 1,000 visits, where the bucket gives what it is asked for, and one more where a listing held more than the page had
room for.

| A page of 50, by how many visits the filter keeps | Listings before | now |
| --- | --- | --- |
| 49 of the newest, then none | 951 | 5 |
| 1 in 20 | 88 | 5 |
| 1 in 100 | 23 | 5 |
| none | 20 | 5 |
| 1 in 3 | 12 | 2 |
| 9 in 10 | 3 | 3 |

A filter that keeps nearly all reads somewhat more: 156 visits' heads for a page, where it was 56. A list with no filter asks as before.

## What a product must do

Nothing. The answer, its cursor and the wire are as they were.
