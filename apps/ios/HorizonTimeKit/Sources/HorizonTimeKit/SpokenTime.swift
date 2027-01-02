import Foundation

// Reading a Horizon Time as it's said to Siri: "tomorrow at 1 till set", which
// is 1:00 tilset on tomorrow's page. Speech comes back as ordinary words, and
// the four labels aren't any, so each is read by how it sounds ("till set",
// "past rise") as well as by what it means ("before sunset"). In English, as
// the app is.
//
// Every word has to be understood. Siri asks again where one isn't, which is
// better than an event at a time nobody said.

/// A time said aloud, before it's known what day it is or where.
public struct SpokenTime: Hashable, Sendable {
  public enum Day: Hashable, Sendable {
    /// None was said: the next time it comes round.
    case unsaid
    /// So many days from today.
    case ahead(Int)
    /// 1 for Sunday to 7 for Saturday, as `Calendar` numbers them. `next`
    /// is the one in the week after this.
    case weekday(Int, next: Bool)
    /// What's unsaid is filled in with the first such date from today on,
    /// which has to fall on `weekday` where that was said too.
    case date(year: Int?, month: Int?, day: Int, weekday: Int?)
  }

  public var day: Day
  /// Whether a night was said, as in "tonight" or "Friday night": its
  /// `tilrise` is on the next day's page.
  public var isNight: Bool
  public var label: HorizonLabel
  /// Minutes since or until the crossing the label names.
  public var minutes: Int
  /// How long the event is, in minutes, where that was said.
  public var length: Int?

  public init(
    day: Day = .unsaid, isNight: Bool = false, label: HorizonLabel, minutes: Int,
    length: Int? = nil
  ) {
    self.day = day
    self.isNight = isNight
    self.label = label
    self.minutes = minutes
    self.length = length
  }

  /// Nil where `text` isn't one time, understood whole.
  public init?(_ text: String) {
    guard let parsed = Self.parse(Word.split(text)) else { return nil }
    self = parsed
  }
}

// MARK: - On the calendar

extension SpokenTime {
  /// Why a time that was understood can't be placed.
  public enum Failure: Error, Hashable, Sendable {
    /// There's no such date, such as February 30, or it isn't the day of the
    /// week it was said to be.
    case noSuchDate
    /// The count is longer than the daytime or night it runs in, which is
    /// `longest` minutes on `date`.
    case countTooLong(date: CalendarDate, longest: Int)
    /// The sun doesn't cross the horizon there then.
    case noCrossing
  }

  /// The moment this is, said at `now`, and its clock instant. Today is the
  /// page the calendar has open, which turns over in the middle of the night.
  public func resolve(now: Date, _ coordinates: HorizonCoordinates, calendar: Calendar) throws
    -> (moment: HorizonMoment, instant: Date)
  {
    let today = CalendarDay.today(now, coordinates, calendar)
    func placed(_ date: CalendarDate) throws -> (moment: HorizonMoment, instant: Date) {
      let moment = HorizonMoment(date: date, label: label, minutes: minutes)
      if let instant = moment.countedInstant(coordinates) { return (moment, instant) }
      guard let longest = HorizonMoment.longestCount(label, on: date, coordinates) else {
        throw Failure.noCrossing
      }
      throw Failure.countTooLong(date: date, longest: longest)
    }
    /// The first of `dates` it's still to come on, or else the last.
    func upcoming(_ dates: [CalendarDate]) throws -> (moment: HorizonMoment, instant: Date) {
      for date in dates.dropLast() {
        let found = try placed(date)
        if found.instant >= now { return found }
      }
      return try placed(dates.last!)
    }

    // A night's tilrise is counted to the next morning's sunrise.
    let overnight = isNight && label == .tilrise ? 1 : 0
    switch day {
    case .unsaid:
      return try upcoming([today, today.adding(days: 1)])
    case .ahead(0) where overnight == 1:
      // Said after midnight, tonight's sunrise is the one still to come.
      return try upcoming([today, today.adding(days: 1)])
    case .ahead(let days):
      return try placed(today.adding(days: days + overnight))
    case .weekday(let weekday, let next):
      let ahead = (weekday - today.weekday + 7) % 7
      if next {
        let weekStart = (today.weekday - calendar.firstWeekday + 7) % 7
        let inWeek = (weekday - calendar.firstWeekday + 7) % 7
        return try placed(today.adding(days: 7 - weekStart + inWeek + overnight))
      }
      let date = today.adding(days: ahead + overnight)
      return ahead == 0 ? try upcoming([date, date.adding(days: 7)]) : try placed(date)
    case .date(let year, let month, let day, let weekday):
      guard let date = CalendarDay.first(year: year, month: month, day: day, from: today),
        weekday == nil || weekday == date.weekday
      else { throw Failure.noSuchDate }
      return try placed(date.adding(days: overnight))
    }
  }
}

private enum CalendarDay {
  static func today(_ now: Date, _ coordinates: HorizonCoordinates, _ calendar: Calendar)
    -> CalendarDate
  {
    Day.date(onTimelineAt: now, coordinates, calendar: calendar)
  }

  /// The first date from `today` on that matches, or exactly the one said
  /// where the year was; nil if there's none.
  static func first(year: Int?, month: Int?, day: Int, from today: CalendarDate) -> CalendarDate? {
    func real(_ year: Int, _ month: Int) -> CalendarDate? {
      guard (1...12).contains(month), (1...31).contains(day) else { return nil }
      let date = CalendarDate(year: year, month: month, day: day)
      // One that doesn't exist comes back as another.
      return date.adding(days: 0) == date ? date : nil
    }
    if let year { return month.flatMap { real(year, $0) } }
    if let month {
      // Eight years always holds a February 29.
      return (0...8).lazy.compactMap { real(today.year + $0, month) }.first { $0 >= today }
    }
    return (0...2).lazy.compactMap { ahead in
      let months = today.month - 1 + ahead
      return real(today.year + months / 12, months % 12 + 1)
    }.first { $0 >= today }
  }
}

// MARK: - Said back

extension SpokenTime {
  /// The count and its label as they're said: `1 tilset`, `1:30 pastrise`,
  /// `45 minutes tilrise`, and a crossing itself by its name.
  public static func words(_ label: HorizonLabel, minutes: Int) -> String {
    if minutes == 0, label == .pastrise { return "sunrise" }
    if minutes == 0, label == .pastset { return "sunset" }
    return "\(count(minutes)) \(label.rawValue)"
  }

  private static func count(_ minutes: Int) -> String {
    let (hours, rest) = (minutes / 60, minutes % 60)
    if hours == 0 { return rest == 1 ? "1 minute" : "\(rest) minutes" }
    return rest == 0 ? "\(hours)" : "\(hours):\(rest < 10 ? "0" : "")\(rest)"
  }

  /// A time Siri is told of ahead, since a phrase that gives one outright can
  /// only choose from a list. Each way of saying it reads back as `time`.
  public struct Choice: Hashable, Sendable {
    public let time: SpokenTime
    /// E.g. `tomorrow at 1 tilset`.
    public let text: String
    /// E.g. `tomorrow at 1 till set` and `tomorrow at 1 hour before sunset`.
    public let synonyms: [String]
  }

  /// What can be said in one breath: today, tomorrow or neither, at each
  /// crossing and at the counts people round to. Siri allows an app 1,000
  /// phrases, counting one for every choice in every phrase, and mistakes
  /// like for like more easily the more there are. Anything else is said when
  /// it asks for the time.
  public static let choices: [Choice] = {
    let days: [(Day, String)] = [(.unsaid, ""), (.ahead(0), "today "), (.ahead(1), "tomorrow ")]
    let counts = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360]
    return days.flatMap { day, name in
      let crossings = [HorizonLabel.pastrise, .pastset].map { label in
        Choice(
          time: SpokenTime(day: day, label: label, minutes: 0),
          text: "\(name)at \(words(label, minutes: 0))", synonyms: [])
      }
      let counted = HorizonMoment.pageOrder.flatMap { label in
        counts.map { minutes in
          Choice(
            time: SpokenTime(day: day, label: label, minutes: minutes),
            text: "\(name)at \(words(label, minutes: minutes))",
            synonyms: [
              "\(name)at \(count(minutes)) \(label.sound)",
              "\(name)at \(length(minutes)) \(label.meaning)",
            ])
        }
      }
      return crossings + counted
    }
  }()

  /// E.g. `1 hour 30 minutes`.
  private static func length(_ minutes: Int) -> String {
    let (hours, rest) = (minutes / 60, minutes % 60)
    return [
      hours == 0 ? nil : hours == 1 ? "1 hour" : "\(hours) hours",
      rest == 0 ? nil : rest == 1 ? "1 minute" : "\(rest) minutes",
    ].compactMap { $0 }.joined(separator: " ")
  }
}

extension HorizonLabel {
  /// The label in words speech comes back as.
  fileprivate var sound: String {
    switch self {
    case .pastrise: "past rise"
    case .tilset: "till set"
    case .pastset: "past set"
    case .tilrise: "till rise"
    }
  }

  fileprivate var meaning: String {
    switch self {
    case .pastrise: "after sunrise"
    case .tilset: "before sunset"
    case .pastset: "after sunset"
    case .tilrise: "before sunrise"
    }
  }
}

// MARK: - Words

private enum Word: Hashable {
  case number(Double)
  /// E.g. `1:30`.
  case clock(Int, Int)
  /// E.g. `5th`.
  case ordinal(Int)
  case word(String)

  static func isWord(_ word: Word?, _ options: String...) -> Bool {
    guard case .word(let text)? = word else { return false }
    return options.contains(text)
  }

  /// `text` in lower case, cut into words, with its numbers read whether
  /// they're in digits or spelled out.
  static func split(_ text: String) -> [Word] {
    let pieces = pieces(of: text)
    var words: [Word] = []
    var index = 0
    while index < pieces.count {
      let piece = pieces[index]
      index += 1
      if let tens = Self.tens[piece] {
        // Forty five, twenty first.
        let next = index < pieces.count ? pieces[index] : ""
        if let ones = small.firstIndex(of: next), (1...9).contains(ones) {
          words.append(.number(Double(tens + ones)))
          index += 1
        } else if let ones = ordinals.firstIndex(of: next), (1...9).contains(ones) {
          words.append(.ordinal(tens + ones))
          index += 1
        } else {
          words.append(.number(Double(tens)))
        }
      } else {
        words += read(piece)
      }
    }
    return words
  }

  /// Runs of letters, and of digits with the colon or point between them.
  private static func pieces(of text: String) -> [String] {
    enum Kind { case letter, digit, other }
    // Dropped rather than cut at: o'clock, 'til.
    let characters = text.lowercased().filter { !"'’‘".contains($0) }.map { $0 }
    func kind(_ index: Int) -> Kind {
      guard characters.indices.contains(index) else { return .other }
      let character = characters[index]
      if character.isASCII, character.isNumber { return .digit }
      if character.isLetter { return .letter }
      let joins = ":.".contains(character) && characters.indices.contains(index + 1)
      return joins && index > 0 && characters[index - 1].isNumber && characters[index + 1].isNumber
        ? .digit : .other
    }
    var pieces: [String] = []
    var last = Kind.other
    for (index, character) in characters.enumerated() {
      let this = kind(index)
      if this != .other {
        if this == last { pieces[pieces.count - 1].append(character) } else { pieces.append(String(character)) }
      }
      last = this
    }
    // 5th is the number and its ending.
    var joined: [String] = []
    for piece in pieces {
      if ["st", "nd", "rd", "th"].contains(piece), let number = joined.last, Int(number) != nil {
        joined[joined.count - 1] += piece
      } else {
        joined.append(piece)
      }
    }
    return joined
  }

  private static func read(_ piece: String) -> [Word] {
    if let number = small.firstIndex(of: piece) { return [.number(Double(number))] }
    if let number = ordinals.firstIndex(of: piece), number > 0 { return [.ordinal(number)] }
    if let words = joined[piece] { return words.map(Word.word) }
    guard piece.first?.isNumber == true else { return [.word(piece)] }
    if let ending = piece.firstIndex(where: \.isLetter) {
      return [Int(piece[..<ending]).map(Word.ordinal) ?? .word(piece)]
    }
    let parts = piece.split(separator: ":").map { Int($0) }
    if parts.count == 2, let hours = parts[0], let minutes = parts[1], hours <= 24,
      minutes < 60
    {
      return [.clock(hours, minutes)]
    }
    return [Double(piece).map(Word.number) ?? .word(piece)]
  }

  /// The labels, and how else they're run together.
  private static let joined: [String: [String]] = [
    "tilset": ["til", "set"], "tillset": ["til", "set"],
    "tilrise": ["til", "rise"], "tillrise": ["til", "rise"],
    "pastset": ["past", "set"], "pastrise": ["past", "rise"],
  ]

  private static let small = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
    "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
  ]
  private static let tens = ["twenty": 20, "thirty": 30, "forty": 40, "fifty": 50]
  private static let ordinals = [
    "", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
    "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth",
    "eighteenth", "nineteenth", "twentieth",
  ]
}

/// Takes words from the front, each step only where what it's after is there.
private struct WordReader {
  private(set) var rest: ArraySlice<Word>

  init(_ words: ArraySlice<Word>) { rest = words }

  var isAtEnd: Bool { rest.isEmpty }

  mutating func take() -> Word? { rest.popFirst() }

  /// Takes the next word where it's one of `options`.
  mutating func take(_ options: String...) -> Bool {
    guard case .word(let text)? = rest.first, options.contains(text) else { return false }
    rest.removeFirst()
    return true
  }

  /// Takes the next number where it's whole and in `range`.
  mutating func takeWhole(_ range: ClosedRange<Int>) -> Int? {
    guard case .number(let value)? = rest.first, let whole = Int(exactly: value), range.contains(whole)
    else { return nil }
    rest.removeFirst()
    return whole
  }

  /// Runs `step`, putting back what it took where it comes to nothing.
  mutating func attempt<Result>(_ step: (inout WordReader) -> Result?) -> Result? {
    var copy = self
    guard let result = step(&copy) else { return nil }
    self = copy
    return result
  }
}

// MARK: - Reading it

extension SpokenTime {
  /// Finds the crossing and what it's counted by, then makes sure everything
  /// around them is a day, a length or a word that adds nothing.
  private static func parse(_ words: [Word]) -> SpokenTime? {
    let ends = words.indices.filter {
      Word.isWord(words[$0], "set", "sets", "sunset", "rise", "rises", "sunrise")
    }
    // Two crossings is a range, or not one time.
    guard ends.count == 1, let end = ends.first else { return nil }
    let isSunset = Word.isWord(words[end], "set", "sets", "sunset")
    var start = end
    var namesSun = Word.isWord(words[end], "sunset", "sunrise")
    if !namesSun, start > 0, Word.isWord(words[start - 1], "sun") {
      namesSun = true
      start -= 1
    }
    if start > 0, Word.isWord(words[start - 1], "the") { start -= 1 }
    let after = words[(end + 1)...]

    let isBefore = start > 0 && Word.isWord(words[start - 1], "til", "till", "until", "to", "before")
    let isAfter = start > 0 && Word.isWord(words[start - 1], "past", "passed", "after")
    guard isBefore || isAfter else {
      // The crossing itself, which reads as 0:00 past it. "Set" alone isn't.
      guard namesSun, let context = Context(before: words[..<start], after: after) else { return nil }
      return context.time(isSunset ? .pastset : .pastrise, minutes: 0)
    }

    let label: HorizonLabel =
      isBefore ? (isSunset ? .tilset : .tilrise) : (isSunset ? .pastset : .pastrise)
    let count = words[..<(start - 1)]
    // The longest count that leaves the rest making sense: "January 5 30
    // minutes before sunset" is half an hour, on the 5th.
    for index in count.indices {
      if let amount = amount(count[index...]),
        let context = Context(before: words[..<index], after: after)
      {
        return context.time(label, minutes: amount.minutes)
      }
    }
    return nil
  }

  /// A length of time that's all of `words`, in minutes, and whether its
  /// unit was said: a bare `1` is an hour, as `1 tilset` is.
  private static func amount(_ words: ArraySlice<Word>) -> (minutes: Int, hasUnit: Bool)? {
    var reader = WordReader(words)
    guard let amount = takeAmount(&reader), reader.isAtEnd, amount.minutes <= 24 * 60 else { return nil }
    return amount
  }

  private static func takeAmount(_ reader: inout WordReader) -> (minutes: Int, hasUnit: Bool)? {
    // Half an hour, a quarter of an hour, and half or quarter past.
    if let fraction = reader.attempt({ takeFraction(&$0) }) { return fraction }
    // An hour, or an hour and ten minutes.
    if reader.attempt({ ($0.take("a", "an") || true) && takeHours(&$0) ? true : nil }) != nil {
      return (60 + (reader.attempt { takeMinutes(&$0) } ?? 0), true)
    }
    guard let first = reader.take() else { return nil }
    if case .clock(let hours, let minutes) = first {
      return (hours * 60 + minutes, takeHours(&reader))
    }
    guard case .number(let value) = first else { return nil }
    if takeMinuteUnit(&reader) { return Int(exactly: value).map { ($0, true) } }
    if reader.attempt({ $0.take("quarters") ? true : nil }) != nil {
      guard value == 3 else { return nil }
      _ = reader.attempt { takeOfAnHour(&$0) }
      return (45, true)
    }
    // One and a half hours.
    if value <= 24, let fraction = reader.attempt({ takeAndFraction(&$0) }) {
      return (Int(value * 60) + fraction, takeHours(&reader))
    }
    if takeHours(&reader) {
      let more = reader.attempt { takeAndFraction(&$0) ?? takeMinutes(&$0) } ?? 0
      guard let minutes = Int(exactly: (value * 60).rounded()) else { return nil }
      return (minutes + more, true)
    }
    guard let whole = Int(exactly: value) else { return nil }
    // One thirty, one oh five, and 130, as 1:30 can be written down.
    if whole >= 100 { return whole % 100 < 60 ? (whole / 100 * 60 + whole % 100, false) : nil }
    if let minutes = reader.takeWhole(10...59) { return (whole * 60 + minutes, false) }
    if let minutes = reader.attempt({ $0.take("oh", "o") ? $0.takeWhole(1...9) : nil }) {
      return (whole * 60 + minutes, false)
    }
    _ = reader.take("oclock")
    return (whole * 60, false)
  }

  private static func takeHours(_ reader: inout WordReader) -> Bool {
    reader.take("hour", "hours", "hr", "hrs", "h")
  }

  private static func takeMinuteUnit(_ reader: inout WordReader) -> Bool {
    reader.take("minute", "minutes", "min", "mins", "m")
  }

  /// `and 10 minutes`, `10 minutes` or `and a half`, after hours.
  private static func takeMinutes(_ reader: inout WordReader) -> Int? {
    if let fraction = reader.attempt({ takeAndFraction(&$0) }) { return fraction }
    _ = reader.take("and")
    guard let minutes = reader.takeWhole(1...59) else { return nil }
    _ = takeMinuteUnit(&reader)
    return minutes
  }

  /// `and a half` or `and a quarter`.
  private static func takeAndFraction(_ reader: inout WordReader) -> Int? {
    guard reader.take("and") else { return nil }
    _ = reader.take("a")
    return reader.take("half") ? 30 : reader.take("quarter") ? 15 : nil
  }

  private static func takeFraction(_ reader: inout WordReader) -> (minutes: Int, hasUnit: Bool)? {
    _ = reader.take("a")
    let isHalf = reader.take("half")
    guard isHalf || reader.take("quarter") else { return nil }
    return (isHalf ? 30 : 15, reader.attempt { takeOfAnHour(&$0) } != nil)
  }

  private static func takeOfAnHour(_ reader: inout WordReader) -> Bool? {
    _ = reader.take("of")
    _ = reader.take("a", "an")
    return takeHours(&reader) ? true : nil
  }

  /// What's said around the time: its day, and how long the event is.
  private struct Context {
    var day: Day?
    var weekday: (Int, next: Bool)?
    var isNight = false
    var length: Int?

    /// Nil where there's a word in either that isn't understood. They're
    /// read apart, since nothing runs on across the time between them.
    init?(before: ArraySlice<Word>, after: ArraySlice<Word>) {
      guard read(before), read(after) else { return nil }
      if let (weekday, next) = weekday {
        switch day {
        case nil: day = .weekday(weekday, next: next)
        case .date(let year, let month, let date, _) where !next:
          day = .date(year: year, month: month, day: date, weekday: weekday)
        default: return nil
        }
      }
    }

    func time(_ label: HorizonLabel, minutes: Int) -> SpokenTime {
      SpokenTime(
        day: day ?? .unsaid, isNight: isNight, label: label, minutes: minutes, length: length)
    }

    private mutating func read(_ words: ArraySlice<Word>) -> Bool {
      var reader = WordReader(words)
      while !reader.isAtEnd {
        if let length = reader.attempt({ Self.takeLength(&$0) }) {
          guard self.length == nil else { return false }
          self.length = length
        } else if let day = reader.attempt({ Self.takeDay(&$0) }) {
          guard self.day == nil else { return false }
          self.day = day
        } else if let weekday = reader.attempt({ Self.takeWeekday(&$0) }) {
          guard self.weekday == nil else { return false }
          self.weekday = weekday
        } else if reader.take("tonight") {
          guard day == nil else { return false }
          day = .ahead(0)
          isNight = true
        } else if reader.take("night") {
          isNight = true
        } else if !reader.take(
          "at", "on", "the", "for", "in", "morning", "afternoon", "evening", "starting", "please", "um",
          "uh")
        {
          return false
        }
      }
      return true
    }

    /// `for 2 hours`. The unit has to be said.
    private static func takeLength(_ reader: inout WordReader) -> Int? {
      guard reader.take("for"), let amount = takeAmount(&reader), amount.hasUnit, amount.minutes > 0
      else { return nil }
      return amount.minutes
    }

    private static func takeDay(_ reader: inout WordReader) -> Day? {
      if reader.take("today") { return .ahead(0) }
      if reader.take("tomorrow") { return .ahead(1) }
      if reader.take("this") {
        return reader.take("morning", "afternoon", "evening") ? .ahead(0) : nil
      }
      if reader.take("day") {
        return reader.take("after") && reader.take("tomorrow") ? .ahead(2) : nil
      }
      if reader.take("in") {
        guard let count = reader.take("a") ? 1 : reader.takeWhole(1...366) else { return nil }
        return reader.take("day", "days")
          ? .ahead(count) : reader.take("week", "weeks") ? .ahead(count * 7) : nil
      }
      return takeDate(&reader)
    }

    /// `January 5`, `January 5th 2027`, `5th of January` or `the 5th`.
    private static func takeDate(_ reader: inout WordReader) -> Day? {
      let day: Int
      var month = takeMonth(&reader)
      if case .ordinal(let ordinal)? = reader.rest.first {
        _ = reader.take()
        day = ordinal
      } else if let number = reader.takeWhole(1...31) {
        // A bare number is only a date beside its month.
        guard month != nil || isMonth(reader.rest.first) else { return nil }
        day = number
      } else {
        return nil
      }
      if month == nil {
        month = reader.attempt { reader in
          _ = reader.take("of")
          return takeMonth(&reader)
        }
      }
      return .date(
        year: month == nil ? nil : reader.takeWhole(2000...2999), month: month, day: day, weekday: nil)
    }

    private static func takeWeekday(_ reader: inout WordReader) -> (Int, next: Bool)? {
      let next = reader.take("next")
      if !next { _ = reader.take("this") }
      guard case .word(let text)? = reader.take(), let index = weekdays.firstIndex(of: text) else {
        return nil
      }
      return (index + 1, next)
    }

    private static func isMonth(_ word: Word?) -> Bool {
      guard case .word(let text)? = word else { return false }
      return months.contains(text)
    }

    private static func takeMonth(_ reader: inout WordReader) -> Int? {
      guard case .word(let text)? = reader.rest.first, let index = months.firstIndex(of: text) else {
        return nil
      }
      _ = reader.take()
      return index + 1
    }

    private static let weekdays = [
      "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
    ]
    private static let months = [
      "january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
      "november", "december",
    ]
  }
}
