import SwiftUI
import UniformTypeIdentifiers

/// The projects as the Mac's sidebar arranges them: in its order, in its
/// folders — folders in folders too, each a step further in — which fold
/// and open, and starred where it stars them.
///
/// Each row has a handle on its right: held, it lifts the row, which then
/// goes before whichever row it is dropped on (into that row's folder),
/// into a folder dropped on its name, or to the end below the last. Only
/// the handle carries a row, so a scroll or a tap never moves one. Every
/// move and fold goes to the Mac too, and its windows follow.
///
/// Held down, a row opens its menu: rename, star, hide, a folder, remove
/// (SidebarMenu.swift).
struct SidebarList: View {
    var report: StatusReport
    var edit: SidebarEdit
    @Environment(RuriModel.self) private var model

    enum Entry: Identifiable {
        /// A folder, every project in it at any depth, the folder it is
        /// in, and how many folders deep it stands.
        case folder(SidebarLayout.Folder, [StatusProject], String?, Int)
        /// A project, the folder it is in, and how many folders deep.
        case project(StatusProject, String?, Int)

        var id: String {
            switch self {
            case .folder(let folder, _, _, _): "folder:\(folder.id)"
            case .project(let project, _, _): "project:\(project.macId ?? project.name)"
            }
        }
    }

    /// The rows, top to bottom: a folded folder's insides are out of sight.
    /// A project the layout doesn't place goes at the end.
    static func entries(_ report: StatusReport, _ layout: SidebarLayout) -> [Entry] {
        var byId: [String: StatusProject] = [:]
        for project in report.projects { if let id = project.macId { byId[id] = project } }
        var placed = Set<String>()
        var crossed = Set<String>()
        var entries: [Entry] = []
        func walk(_ ids: [String], in parent: String?, depth: Int) {
            for id in ids {
                if let folder = layout.folder(id) {
                    guard crossed.insert(id).inserted else { continue }
                    let all = layout.projects(in: id)
                    entries.append(.folder(folder, all.compactMap { byId[$0] }, parent, depth))
                    if folder.collapsed == true {
                        placed.formUnion(all)
                    } else {
                        walk(folder.projects, in: folder.id, depth: depth + 1)
                    }
                } else if let project = byId[id] {
                    entries.append(.project(project, parent, depth))
                    placed.insert(id)
                }
            }
        }
        walk(layout.order, in: nil, depth: 0)
        for project in report.projects where !(project.macId.map(placed.contains) ?? false) {
            entries.append(.project(project, nil, 0))
        }
        return entries
    }

    var body: some View {
        if let layout = report.sidebar {
            VStack(spacing: 0) {
                RowSection(title: "Projects") {
                    ForEach(Self.entries(report, layout)) { entry in
                        switch entry {
                        case .folder(let folder, let inside, _, let depth):
                            FolderRow(folder: folder, inside: inside, depth: depth) {
                                model.fold(folder.id, folder.collapsed != true)
                            }
                            .contextMenu { FolderMenu(folder: folder, edit: edit) }
                            .droppable(fill: true) { dropped($0, onFolder: folder.id, layout) }
                            .overlay(alignment: .trailing) { handle(folder.id, folder.name, layout) }
                        case .project(let project, let folder, let depth):
                            row(project, depth: depth)
                                .droppable { dropped($0, before: project.macId, in: folder, layout) }
                                .overlay(alignment: .trailing) {
                                    if let id = project.macId { handle(id, project.name, layout) }
                                }
                        }
                    }
                }
                // below the last row: the end of the list
                Color.clear
                    .frame(height: 36)
                    .droppable { id in model.move(id, into: nil, before: nil) }
                if let hidden = report.hidden, !hidden.isEmpty {
                    HiddenFold(hidden: hidden)
                        .padding(.top, -24)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        } else {
            // a Mac from before the phone was told its sidebar
            RowSection(title: "Projects") {
                ForEach(report.projects) { project in row(project, depth: 0) }
            }
        }
    }

    private func row(_ project: StatusProject, depth: Int) -> some View {
        NavigationLink(value: Destination.project(project)) {
            ProjectRow(project: project, depth: depth)
                // room for the handle over the row's right edge
                .padding(.trailing, report.sidebar == nil ? 0 : 30)
        }
        .buttonStyle(RowPress())
        .contextMenu { ProjectMenu(project: project, edit: edit) }
        .accessibilityIdentifier("project.\(project.name)")
    }

    private func handle(_ id: String, _ name: String, _ layout: SidebarLayout) -> some View {
        DragHandle(id: id, name: name)
            .accessibilityAction(named: "Move Up") { shift(id, up: true, layout) }
            .accessibilityAction(named: "Move Down") { shift(id, up: false, layout) }
    }

    // MARK: where a drop puts things

    /// Dropped on a project's row: before it, in its folder — a project or
    /// a folder alike (a folder never into itself; the layout refuses).
    private func dropped(_ id: String, before target: String?, in folder: String?, _ layout: SidebarLayout) {
        guard let target else { return }
        model.move(id, into: folder, before: target)
    }

    /// Dropped on a folder's name: it goes in, at the end — a folder too,
    /// unless that folder is inside the one carried.
    private func dropped(_ id: String, onFolder folder: String, _ layout: SidebarLayout) {
        model.move(id, into: folder, before: nil)
    }

    /// One place up or down among its neighbours. Something at the top or
    /// the bottom of its folder steps out of it, just above or below.
    private func shift(_ id: String, up: Bool, _ layout: SidebarLayout) {
        let folder = layout.folder(holding: id)?.id
        let list = folder.flatMap { layout.folder($0)?.projects } ?? layout.order
        guard let at = list.firstIndex(of: id) else { return }
        let after = { (list: [String], at: Int) in at + 1 < list.count ? list[at + 1] : nil }
        if up {
            if at > 0 {
                model.move(id, into: folder, before: list[at - 1])
            } else if let folder {
                model.move(id, into: layout.folder(holding: folder)?.id, before: folder)
            }
        } else if at + 1 < list.count {
            model.move(id, into: folder, before: after(list, at + 1))
        } else if let folder {
            let outer = layout.folder(holding: folder)?.id
            let line = outer.flatMap { layout.folder($0)?.projects } ?? layout.order
            if let place = line.firstIndex(of: folder) {
                model.move(id, into: outer, before: after(line, place))
            }
        }
    }
}

/// A folder in the list: a tap folds or opens it. Folded, it still says how
/// many projects are in it, and whether any is at work or waiting on you.
private struct FolderRow: View {
    var folder: SidebarLayout.Folder
    /// Every project in it, at any depth.
    var inside: [StatusProject]
    /// How many folders it is in.
    var depth = 0
    var toggle: () -> Void
    @Environment(\.palette) private var palette

    private var folded: Bool { folder.collapsed == true }

    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 10) {
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(palette.inkSoft)
                    .rotationEffect(.degrees(folded ? 0 : 90))
                    .frame(width: 20, height: 22)
                Text(folder.name)
                    .font(.ruri(.body, .medium))
                    .foregroundStyle(palette.ink)
                    .lineLimit(1)
                Spacer(minLength: 8)
                if folded {
                    if inside.contains(where: { $0.state == .needsYou }) {
                        StateGlyph(state: .needsYou)
                    } else if inside.contains(where: { $0.state == .working }) {
                        StateGlyph(state: .working)
                    }
                }
                Text("\(inside.count)")
                    .font(.ruri(.footnote))
                    .foregroundStyle(palette.inkFaint)
                    .monospacedDigit()
            }
            .padding(.leading, 10 + 18 * CGFloat(depth))
            .padding(.trailing, 44)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(RowPress())
        .animation(.snappy(duration: 0.2), value: folded)
        .accessibilityLabel("\(folder.name), folder, \(inside.count) \(inside.count == 1 ? "project" : "projects")")
        .accessibilityValue(folded ? "folded" : "open")
        .accessibilityIdentifier("folder.\(folder.name)")
    }
}

/// The grip on a row's right: the only place a row can be lifted from.
private struct DragHandle: View {
    var id: String
    var name: String
    @Environment(\.palette) private var palette

    var body: some View {
        Image(systemName: "line.3.horizontal")
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(palette.inkFaint)
            .frame(width: 40, height: 44)
            .contentShape(.rect)
            .onDrag {
                NSItemProvider(object: id as NSString)
            } preview: {
                Text(name)
                    .font(.ruri(.body, .medium))
                    .foregroundStyle(palette.ink)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(palette.raised, in: .capsule)
            }
            .accessibilityLabel("Move \(name)")
            .accessibilityHint("Drag to put it somewhere else in the sidebar.")
            .accessibilityIdentifier("handle.\(name)")
    }
}

extension View {
    /// Somewhere a carried row can be dropped: marked with a line along its
    /// top while one is over it — or, for a folder (`fill`), washed over,
    /// since what is dropped there goes in.
    func droppable(fill: Bool = false, _ drop: @escaping (String) -> Void) -> some View {
        modifier(Droppable(fill: fill, drop: drop))
    }
}

private struct Droppable: ViewModifier {
    var fill: Bool
    var drop: (String) -> Void
    @Environment(\.palette) private var palette
    @State private var over = false

    func body(content: Content) -> some View {
        content
            .background { if over, fill { palette.fill } }
            .overlay(alignment: .top) {
                if over, !fill {
                    palette.accent
                        .frame(height: 2)
                        .padding(.horizontal, 8)
                }
            }
            .onDrop(of: [.plainText, .text], isTargeted: $over) { providers in
                guard let provider = providers.first else { return false }
                _ = provider.loadObject(ofClass: NSString.self) { item, _ in
                    guard let id = item as? NSString else { return }
                    let text = String(id)
                    Task { @MainActor in drop(text) }
                }
                return true
            }
    }
}
