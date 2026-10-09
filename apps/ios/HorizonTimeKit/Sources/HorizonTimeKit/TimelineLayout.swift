import Foundation

/// Side-by-side columns for overlapping events on a day's timeline, the way
/// Calendar lays them out: events that overlap, directly or through a chain
/// of others, form a cluster, and each cluster's events share its width
/// equally, with each event in the leftmost column free when it starts.
public enum TimelineLayout {
  public struct Item<ID: Hashable>: Hashable {
    public let id: ID
    public let start: Date
    public let end: Date

    public init(id: ID, start: Date, end: Date) {
      self.id = id
      self.start = start
      self.end = end
    }
  }

  public struct Placement: Hashable, Sendable {
    /// 0-based, from the left.
    public let column: Int
    /// How many columns the event's cluster is split into.
    public let columns: Int

    public init(column: Int, columns: Int) {
      self.column = column
      self.columns = columns
    }
  }

  /// Each item's column. Items shorter than `minimumDuration` are treated as
  /// that long, since they're drawn at least that tall and would otherwise
  /// be drawn over whatever starts just after them.
  public static func place<ID: Hashable>(
    _ items: [Item<ID>], minimumDuration: TimeInterval
  ) -> [ID: Placement] {
    let sorted = items.sorted {
      $0.start != $1.start ? $0.start < $1.start : $0.end > $1.end
    }
    var placements: [ID: Placement] = [:]
    var cluster: [(id: ID, column: Int)] = []
    var columnEnds: [Date] = []
    var clusterEnd = Date.distantPast

    func closeCluster() {
      for member in cluster {
        placements[member.id] = Placement(column: member.column, columns: columnEnds.count)
      }
      cluster = []
      columnEnds = []
    }

    for item in sorted {
      let end = max(item.end, item.start.addingTimeInterval(minimumDuration))
      if item.start >= clusterEnd { closeCluster() }
      if let free = columnEnds.firstIndex(where: { $0 <= item.start }) {
        columnEnds[free] = end
        cluster.append((item.id, free))
      } else {
        columnEnds.append(end)
        cluster.append((item.id, columnEnds.count - 1))
      }
      clusterEnd = cluster.count == 1 ? end : max(clusterEnd, end)
    }
    closeCluster()
    return placements
  }
}
