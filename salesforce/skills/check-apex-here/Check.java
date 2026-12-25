import apex.jorje.lsp.api.client.ExtendedLanguageClient;
import apex.jorje.lsp.api.services.ApexCompilerService;
import apex.jorje.lsp.impl.injection.ApexLanguageServerModule;
import apex.jorje.lsp.impl.services.ApexLanguageServer;
import apex.jorje.semantic.compiler.*;
import com.google.inject.Guice;
import com.google.inject.Injector;
import org.eclipse.lsp4j.*;
import java.lang.reflect.Proxy;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

// Hands every Apex file to the compiler inside the VS Code Apex extension, all at once (its editor server only
// takes one at a time, and then reports test-visible members and much else as errors). Run by check.mjs, which
// lays out the folder. Prints "path<tab>line<tab>message" for each error, then "DONE <files compiled>".
public class Check {
    public static void main(String[] args) {
        try { run(args); } catch (Throwable t) { t.printStackTrace(); System.exit(3); }
    }

    static void run(String[] args) throws Exception {
        java.io.PrintStream out = System.out;
        System.setOut(System.err);
        Path root = Path.of(args[0]).toAbsolutePath();
        CountDownLatch indexed = new CountDownLatch(1);
        ExtendedLanguageClient client = (ExtendedLanguageClient) Proxy.newProxyInstance(Check.class.getClassLoader(),
            new Class<?>[] {ExtendedLanguageClient.class}, (proxy, method, a) -> {
                if (method.getName().equals("doneIndexing")) indexed.countDown();
                if (method.getName().equals("hashCode")) return 1;
                if (method.getName().equals("equals")) return proxy == a[0];
                return method.getReturnType() == CompletableFuture.class ? CompletableFuture.completedFuture(null) : null;
            });
        Injector injector = Guice.createInjector(new ApexLanguageServerModule());
        ApexLanguageServer server = injector.getInstance(ApexLanguageServer.class);
        server.connect(client);
        InitializeParams p = new InitializeParams();
        p.setRootUri(root.toUri().toString());
        p.setRootPath(root.toString());
        p.setCapabilities(new ClientCapabilities());
        p.setWorkspaceFolders(List.of(new WorkspaceFolder(root.toUri().toString(), "ws")));
        p.setInitializationOptions(new com.google.gson.Gson().toJsonTree(Map.of("enableSynchronizedInitJobs", true, "enableEmbeddedSoqlCompletion", false)));
        server.initialize(p).get(60, TimeUnit.SECONDS);
        server.initialized(new InitializedParams());
        if (!indexed.await(60, TimeUnit.SECONDS)) throw new IllegalStateException("not indexed");
        List<SourceFile> sources = new ArrayList<>();
        for (int i = 1; i < args.length; i++) {
            Path f = Path.of(args[i]).toAbsolutePath();
            sources.add(SourceFile.builder().setBody(Files.readString(f)).setKnownName(f.toUri().toString())
                .setNamespace(Namespaces.create("")).setFileBased(false).setTrusted(false).build());
        }
        List<CodeUnit> units = injector.getInstance(ApexCompilerService.class).compile(sources);
        for (CodeUnit unit : units) {
            String file = Path.of(java.net.URI.create(unit.getSourceFile().getKnownName())).toString();
            for (var e : unit.getErrors().get()) {
                out.println(file + "\t" + e.getLoc().getLine() + "\t" + e.getError().replaceAll("\\s+", " "));
            }
        }
        out.println("DONE " + units.size());
        System.exit(0);
    }
}
