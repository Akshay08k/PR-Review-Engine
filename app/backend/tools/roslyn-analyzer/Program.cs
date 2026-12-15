using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace RoslynAnalyzer;

public sealed record SymbolDto(
    string Name,
    string Kind,
    string FilePath,
    int StartLine,
    int EndLine,
    string? ContainerName);

public sealed record ImportDto(
    string Source,
    List<string> Specifiers,
    string FilePath,
    int Line);

public sealed record ReferenceDto(
    string SymbolName,
    string Kind,
    string FilePath,
    int Line,
    string? TargetFilePath,
    string? TargetSymbol);

public sealed record FileAnalysisDto(
    string FilePath,
    string Language,
    string Analyzer,
    List<SymbolDto> Symbols,
    List<ImportDto> Imports,
    List<ReferenceDto> References);

internal static class Program
{
    public static int Main(string[] args)
    {
        string? rootDir = null;
        var files = new List<string>();

        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--root" && i + 1 < args.Length)
            {
                rootDir = Path.GetFullPath(args[++i]);
            }
            else if (args[i] == "--file" && i + 1 < args.Length)
            {
                files.Add(args[++i]);
            }
        }

        if (string.IsNullOrWhiteSpace(rootDir) || !Directory.Exists(rootDir))
        {
            Console.Error.WriteLine("Missing or invalid --root directory.");
            return 1;
        }

        if (files.Count == 0)
        {
            files = Directory.EnumerateFiles(rootDir, "*.cs", SearchOption.AllDirectories)
                .Select(p => Path.GetRelativePath(rootDir, p).Replace('\\', '/'))
                .ToList();
        }

        var trees = new List<(string RelPath, SyntaxTree Tree)>();
        foreach (var relPath in files)
        {
            var normalizedRel = relPath.Replace('\\', '/');
            var fullPath = Path.GetFullPath(Path.Combine(rootDir, normalizedRel));
            if (!fullPath.StartsWith(rootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                continue;
            }
            var text = File.ReadAllText(fullPath);
            var tree = CSharpSyntaxTree.ParseText(text, path: normalizedRel);
            trees.Add((normalizedRel, tree));
        }

        var coreRefs = new[]
        {
            MetadataReference.CreateFromFile(typeof(object).Assembly.Location),
            MetadataReference.CreateFromFile(typeof(Enumerable).Assembly.Location),
            MetadataReference.CreateFromFile(typeof(Console).Assembly.Location),
        };

        var compilation = CSharpCompilation.Create(
            "PrReviewAnalysis",
            trees.Select(t => t.Tree),
            coreRefs,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary));

        var results = new List<FileAnalysisDto>();

        foreach (var (relPath, tree) in trees)
        {
            var model = compilation.GetSemanticModel(tree);
            var root = tree.GetRoot();
            var symbols = new List<SymbolDto>();
            var imports = new List<ImportDto>();
            var references = new List<ReferenceDto>();

            foreach (var usingNode in root.DescendantNodes().OfType<UsingDirectiveSyntax>())
            {
                var name = usingNode.Name?.ToString();
                if (!string.IsNullOrWhiteSpace(name))
                {
                    var line = usingNode.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
                    imports.Add(new ImportDto(name, new List<string>(), relPath, line));
                }
            }

            foreach (var decl in root.DescendantNodes().OfType<MemberDeclarationSyntax>())
            {
                var declared = model.GetDeclaredSymbol(decl);
                if (declared is null)
                {
                    continue;
                }

                var kind = declared switch
                {
                    INamespaceSymbol => "namespace",
                    INamedTypeSymbol t when t.TypeKind == TypeKind.Interface => "interface",
                    INamedTypeSymbol t when t.TypeKind == TypeKind.Enum => "enum",
                    INamedTypeSymbol t when t.TypeKind == TypeKind.Struct => "type",
                    INamedTypeSymbol => "class",
                    IMethodSymbol => "method",
                    IPropertySymbol => "property",
                    _ => null,
                };

                if (kind is null)
                {
                    continue;
                }

                var span = decl.GetLocation().GetLineSpan();
                var container = declared.ContainingType?.Name;
                symbols.Add(new SymbolDto(
                    declared.Name,
                    kind,
                    relPath,
                    span.StartLinePosition.Line + 1,
                    span.EndLinePosition.Line + 1,
                    container));
            }

            foreach (var inv in root.DescendantNodes().OfType<InvocationExpressionSyntax>())
            {
                var info = model.GetSymbolInfo(inv);
                var target = info.Symbol ?? info.CandidateSymbols.FirstOrDefault();
                var line = inv.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
                var name = target?.Name ?? inv.Expression.ToString();
                var sourceLoc = target?.Locations.FirstOrDefault(l => l.IsInSource);
                var targetFile = sourceLoc?.SourceTree?.FilePath.Replace('\\', '/');
                var targetSymbol = target is not null
                    ? (target.ContainingType is not null ? $"{target.ContainingType.Name}.{target.Name}" : target.Name)
                    : null;

                references.Add(new ReferenceDto(name, "call", relPath, line, targetFile, targetSymbol));
            }

            foreach (var creation in root.DescendantNodes().OfType<ObjectCreationExpressionSyntax>())
            {
                var info = model.GetSymbolInfo(creation.Type);
                var target = info.Symbol ?? info.CandidateSymbols.FirstOrDefault();
                var line = creation.GetLocation().GetLineSpan().StartLinePosition.Line + 1;
                var name = target?.Name ?? creation.Type.ToString();
                var sourceLoc = target?.Locations.FirstOrDefault(l => l.IsInSource);
                var targetFile = sourceLoc?.SourceTree?.FilePath.Replace('\\', '/');
                var targetSymbol = target?.Name;

                references.Add(new ReferenceDto(name, "type", relPath, line, targetFile, targetSymbol));
            }

            results.Add(new FileAnalysisDto(relPath, "csharp", "roslyn", symbols, imports, references));
        }

        var jsonOptions = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        };
        Console.WriteLine(JsonSerializer.Serialize(results, jsonOptions));
        return 0;
    }
}
