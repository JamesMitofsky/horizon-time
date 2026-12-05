package com.ordinaryshapes.horizontimekit

import java.time.Instant

/**
 * Side-by-side columns for overlapping events on a day's timeline, the way
 * calendars lay them out: events that overlap, directly or through a chain of
 * others, form a cluster, and each cluster's events share its width equally,
 * with each event in the leftmost column free when it starts.
 */
object TimelineLayout {
  data class Item<ID>(val id: ID, val start: Instant, val end: Instant)

  data class Placement(
    /** 0-based, from the left. */
    val column: Int,
    /** How many columns the event's cluster is split into. */
    val columns: Int,
  )

  /**
   * Each item's column. Items shorter than `minimumSeconds` are treated as that
   * long, since they're drawn at least that tall and would otherwise be drawn
   * over whatever starts just after them.
   */
  fun <ID> place(items: List<Item<ID>>, minimumSeconds: Long): Map<ID, Placement> {
    val sorted =
      items.sortedWith { a, b ->
        if (a.start != b.start) a.start.compareTo(b.start) else b.end.compareTo(a.end)
      }
    val placements = HashMap<ID, Placement>()
    val cluster = ArrayList<Pair<ID, Int>>()
    val columnEnds = ArrayList<Instant>()
    var clusterEnd = Instant.MIN

    fun closeCluster() {
      for ((id, column) in cluster) placements[id] = Placement(column, columnEnds.size)
      cluster.clear()
      columnEnds.clear()
    }

    for (item in sorted) {
      val least = item.start.plusSeconds(minimumSeconds)
      val end = if (item.end.isAfter(least)) item.end else least
      if (!item.start.isBefore(clusterEnd)) closeCluster()
      val free = columnEnds.indexOfFirst { !it.isAfter(item.start) }
      if (free >= 0) {
        columnEnds[free] = end
        cluster.add(item.id to free)
      } else {
        columnEnds.add(end)
        cluster.add(item.id to columnEnds.size - 1)
      }
      clusterEnd = if (cluster.size == 1) end else maxOf(clusterEnd, end)
    }
    closeCluster()
    return placements
  }
}
