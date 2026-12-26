import SwiftUI

/// What a row in the list can have done to it, a long press away: what the
/// row's buttons and right-click do in the Mac's sidebar.
@MainActor
@Observable
final class SidebarEdit {
    /// A name being typed: something's new one, or a folder's first.
    enum Naming {
        case project(String)
        case folder(String)
        case newFolder(around: String?, inside: String?)

        var title: String {
            switch self {
            case .project: "Rename"
            case .folder: "Rename Folder"
            case .newFolder: "New Folder"
            }
        }
    }

    /// Something about to be removed, once it is confirmed.
    struct Removing {
        var id: String
        var name: String
        var words: String
    }

    var naming: Naming?
    var name = ""
    var removing: Removing?

    func rename(_ project: StatusProject) {
        guard let id = project.macId else { return }
        name = project.name
        naming = .project(id)
    }

    func rename(_ folder: SidebarLayout.Folder) {
        name = folder.name
        naming = .folder(folder.id)
    }

    func newFolder(around: String? = nil, inside: String? = nil) {
        name = ""
        naming = .newFolder(around: around, inside: inside)
    }

    func remove(_ project: StatusProject) {
        guard let id = project.macId else { return }
        removing = Removing(
            id: id, name: project.name,
            words: project.state == .working
                ? "Its chat goes with it, and the work it is doing stops. Files are untouched."
                : "Its chat goes with it. Files are untouched."
        )
    }

    func remove(_ folder: SidebarLayout.Folder) {
        removing = Removing(
            id: folder.id, name: folder.name,
            words: "What is in it stays in the list. If the folder has an agent, its chat goes with it."
        )
    }
}

/// A project's menu, wherever its row is.
struct ProjectMenu: View {
    var project: StatusProject
    var edit: SidebarEdit
    @Environment(RuriModel.self) private var model

    var body: some View {
        if let id = project.macId {
            Button("Rename", systemImage: "pencil") { edit.rename(project) }
            if project.starred == true {
                Button("Unstar", systemImage: "star.slash") { model.star(id, false) }
            } else {
                Button("Star", systemImage: "star") { model.star(id, true) }
            }
            Button("New Folder", systemImage: "folder.badge.plus") { edit.newFolder(around: id) }
            Button("Hide", systemImage: "eye.slash") { withAnimation(.snappy) { model.hide(id) } }
            Divider()
            Button("Remove", systemImage: "trash", role: .destructive) { edit.remove(project) }
        }
    }
}

/// A folder's.
struct FolderMenu: View {
    var folder: SidebarLayout.Folder
    var edit: SidebarEdit

    var body: some View {
        Button("Rename", systemImage: "pencil") { edit.rename(folder) }
        Button("New Folder Inside", systemImage: "folder.badge.plus") { edit.newFolder(inside: folder.id) }
        Divider()
        Button("Remove Folder", systemImage: "trash", role: .destructive) { edit.remove(folder) }
    }
}

/// The projects tucked away, under the list: a line that says how many and
/// opens onto them, each a tap from being back.
struct HiddenFold: View {
    var hidden: [HiddenProject]
    @Environment(RuriModel.self) private var model
    @Environment(\.palette) private var palette
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.snappy(duration: 0.2)) { open.toggle() }
            } label: {
                Text(open ? "Hide \(hidden.count) hidden" : "Show \(hidden.count) hidden")
                    .font(.ruri(.footnote))
                    .foregroundStyle(palette.inkSoft)
                    .padding(.horizontal, 6)
                    .frame(minHeight: 44)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("hidden")
            if open {
                RowGroup {
                    ForEach(hidden) { project in
                        HStack(spacing: 10) {
                            Text(project.name)
                                .font(.ruri(.body, .medium))
                                .foregroundStyle(palette.inkSoft)
                                .lineLimit(1)
                            Spacer(minLength: 8)
                            Button("Unhide") { withAnimation(.snappy) { model.unhide(project.id) } }
                                .font(.ruri(.subheadline, .medium))
                                .foregroundStyle(palette.ink)
                                .buttonStyle(.plain)
                                .frame(minHeight: 44)
                                .contentShape(.rect)
                                .accessibilityLabel("Unhide \(project.name)")
                        }
                        .padding(.leading, 40)
                        .padding(.trailing, 14)
                    }
                }
                .transition(.opacity)
            }
        }
    }
}

extension View {
    /// The questions a row's menu asks — a name, or whether to remove — and
    /// what to say when the Mac couldn't.
    func sidebarQuestions(_ edit: SidebarEdit) -> some View { modifier(SidebarQuestions(edit: edit)) }
}

private struct SidebarQuestions: ViewModifier {
    @Bindable var edit: SidebarEdit
    @Environment(RuriModel.self) private var model

    private var asksName: Binding<Bool> {
        Binding { edit.naming != nil } set: { if !$0 { edit.naming = nil } }
    }

    private var asksRemove: Binding<Bool> {
        Binding { edit.removing != nil } set: { if !$0 { edit.removing = nil } }
    }

    private var hasProblem: Binding<Bool> {
        Binding { model.problem != nil } set: { if !$0 { model.problem = nil } }
    }

    func body(content: Content) -> some View {
        content
            .alert(edit.naming?.title ?? "", isPresented: asksName, presenting: edit.naming) { naming in
                TextField("Name", text: $edit.name)
                    .accessibilityIdentifier("sidebar.name")
                Button("Cancel", role: .cancel) {}
                Button(isNew(naming) ? "Create" : "Rename") { named(naming) }
            }
            .alert(
                "Remove “\(edit.removing?.name ?? "")”?", isPresented: asksRemove, presenting: edit.removing
            ) { removing in
                Button("Cancel", role: .cancel) {}
                Button("Remove", role: .destructive) { withAnimation(.snappy) { model.remove(removing.id) } }
            } message: { removing in
                Text(removing.words)
            }
            .alert(model.problem ?? "", isPresented: hasProblem) {
                Button("OK", role: .cancel) {}
            }
    }

    private func isNew(_ naming: SidebarEdit.Naming) -> Bool {
        if case .newFolder = naming { true } else { false }
    }

    private func named(_ naming: SidebarEdit.Naming) {
        switch naming {
        case .project(let id), .folder(let id): model.rename(id, to: edit.name)
        case .newFolder(let around, let inside):
            withAnimation(.snappy) { model.addFolder(named: edit.name, around: around, inside: inside) }
        }
    }
}
