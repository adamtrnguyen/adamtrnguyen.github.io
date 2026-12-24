# frozen_string_literal: true

require "jekyll"

module MarkdownMirrors
  # Virtual raw Markdown page emitted without Kramdown or HTML layout wrapping.
  class RawMarkdownPage < Jekyll::PageWithoutAFile
    def initialize(site, permalink, markdown)
      super(site, site.source, "", "#{permalink.tr('/', '_').sub(/\A_+/, '')}.txt")
      self.data = {
        "layout" => nil,
        "sitemap" => false,
        "permalink" => permalink
      }
      self.content = markdown
    end

    def render_with_liquid?
      false
    end

    def output_ext
      ".md"
    end
  end

  class Generator < Jekyll::Generator
    safe true
    priority :low

    def generate(site)
      site.pages << RawMarkdownPage.new(site, "/index.md", render_index(site))
      site.pages << RawMarkdownPage.new(site, "/projects.md", render_projects(site))
      site.pages << RawMarkdownPage.new(site, "/library.md", render_library(site))
      site.pages << RawMarkdownPage.new(site, "/notes.md", render_notes_index(site))
      site.pages << RawMarkdownPage.new(site, "/cv.md", render_cv(site))
      site.pages << RawMarkdownPage.new(site, "/colophon.md", render_colophon(site))

      notes_collection = site.collections["notes"]
      return unless notes_collection

      notes_collection.docs.each do |doc|
        slug = doc.data["slug"] || doc.basename_without_ext
        site.pages << RawMarkdownPage.new(site, "/notes/#{slug}.md", render_note(site, doc))
      end
    end

    private

    def format_authors_md(authors, owner_name)
      list = Array(authors).map { |a| a == owner_name ? "**#{a}**" : a }
      return list.first.to_s if list.size <= 1

      "#{list[0..-2].join(', ')}, and #{list[-1]}"
    end

    def render_index(site)
      pubs = site.data["publications"] || []
      news = site.data["news"] || []
      socials = site.data["socials"] || {}
      owner = site.config.dig("author", "name") || "Adam Nguyen"

      lines = [
        "# #{owner}",
        "",
        "Incoming AI Agentic/ML System Co-op at AMD (Hyperloom, Jan to Aug 2027), M.S. CS at UMD, and B.S. CS from Virginia Tech.",
        "",
        "I am an M.S. Computer Science student at the [University of Maryland](https://www.cs.umd.edu/) (expected May 2028) and an Incoming AI Agentic/ML System Co-op at AMD on [AMD Hyperloom](https://github.com/AMD-AGI/Hyperloom) (Jan to Aug 2027, San Jose, CA), after completing my B.S. in Computer Science at Virginia Tech.",
        "",
        "I build the systems and evaluation harnesses around frontier models: sandboxed coding-agent environments, LLM serving and post-training/RL infrastructure (vLLM, PyTorch, FSDP, SFT/DPO, Ray/Slurm, MCP), and verifiable benchmarks that separate real capability gains from measurement bugs. In open source, I maintain [PageGround](https://github.com/adamtrnguyen/pageground) and publish code and artifacts on [GitHub](https://github.com/adamtrnguyen) and [Hugging Face](https://huggingface.co/adamtrnguyen).",
        "",
        "Previously, I conducted research at Virginia Tech's [ReDS Lab](https://reds-lab.github.io/) with [Prof. Ruoxi Jia](https://ruoxijia.net/), co-authoring *Curation-Bench* (EMNLP 2026) and *Retracing the Past* (EMNLP 2025). On Virginia Tech's HokieTokie team in the [Amazon Nova AI Challenge](https://www.amazon.science/nova-ai-challenge/proceedings/data-is-all-you-need-almost-iterative-synthetic-instruction-tuning-for-secure-code-generation), I built AWS p5 and vLLM serving infrastructure and 8B SFT/DPO training pipelines for secure code generation, published in the challenge proceedings.",
        "",
        "## Publications",
        ""
      ]

      pubs.each_with_index do |pub, idx|
        links = ["[#{pub['url_label']}](#{pub['url']})"]
        links << "[PDF](#{pub['pdf']})" if pub["pdf"]
        links << "[arXiv](https://arxiv.org/abs/#{pub['arxiv']})" if pub["arxiv"]
        links << "[Code](#{pub['code']})" if pub["code"]
        links << "[Website](#{pub['website']})" if pub["website"]

        lines << "#{idx + 1}. **#{pub['title']}**"
        lines << "   #{format_authors_md(pub['authors'], owner)}."
        lines << "   #{pub['venue_md']}."
        lines << "   Links: #{links.join(' | ')}"
        lines << ""
      end

      lines << "## News"
      lines << ""
      news.each do |item|
        lines << "- **#{item['date_display']}**: #{item['markdown']}"
      end

      lines << ""
      lines << "## Links"
      lines << ""
      lines << "- GitHub: https://github.com/#{socials['github_username']}" if socials["github_username"]
      lines << "- Google Scholar: https://scholar.google.com/citations?user=#{socials['scholar_userid']}" if socials["scholar_userid"]
      lines << "- Hugging Face: #{socials.dig('huggingface', 'url')}" if socials.dig("huggingface", "url")
      lines << "- X: #{socials.dig('x', 'url')}" if socials.dig("x", "url")
      lines << "- LinkedIn: https://www.linkedin.com/in/#{socials['linkedin_username']}" if socials["linkedin_username"]
      lines << "- Email: #{socials['email']}" if socials["email"]
      lines << ""
      lines.join("\n")
    end

    def render_projects(site)
      projects = site.data["projects"] || []
      lines = [
        "# Projects | Adam Nguyen",
        "",
        "Selected AI systems, LLM serving, post-training, and verifiable evaluation engineering work.",
        "",
        "From Jan to Aug 2027, I will be joining AMD in San Jose, CA as an Incoming AI Agentic/ML System Co-op, focused on research engineering multi-agent systems for [AMD Hyperloom](https://github.com/AMD-AGI/Hyperloom).",
        ""
      ]

      projects.each do |proj|
        lines << "## #{proj['title']}"
        lines << "- **Type**: #{proj['meta']}"
        lines << "- **Summary**: #{proj['summary_md']}"
        lines << "- **Stack**: #{proj['stack']}"
        proj_links = Array(proj["links"])
        if proj_links.size == 1
          lines << "- **Link**: #{proj_links.first['url']}"
        elsif proj_links.size > 1
          joined = proj_links.map { |l| "[#{l['label']}](#{l['url']})" }.join(" | ")
          lines << "- **Links**: #{joined}"
        end
        lines << ""
      end

      lines.join("\n")
    end

    def render_library(site)
      shelves = site.data.dig("library", "shelves") || []
      lines = [
        "# Library | Adam Nguyen",
        "",
        "Books, references, and papers kept near the desk, organized by how they show up in debugging and systems work. Curated starter shelf; `↻` marks formative desk staples I return to most often.",
        ""
      ]

      shelves.each do |shelf|
        lines << "## #{shelf['title']}"
        lines << ""
        if shelf["intro_md"]
          lines << shelf["intro_md"]
          lines << ""
        end
        Array(shelf["items"]).each do |item|
          mark = item["reread"] ? " ↻" : ""
          url_suffix = item["url"] ? " (#{item['url']})" : ""
          lines << "- ***#{item['title']}***#{mark}, #{item['by']} `#{item['page_ref']}`#{url_suffix}"
          lines << "  #{item['consequence_md']}"
        end
        lines << ""
      end

      lines << "---"
      lines << ""
      lines << "Keeping chapter and page coordinates beside every reference reflects the same provenance habit behind [PageGround](https://github.com/adamtrnguyen/pageground), where claims resolve to exact `(document_id, pdf_page)` spans."
      lines << ""
      lines.join("\n")
    end

    def render_notes_index(site)
      docs = site.collections["notes"] ? site.collections["notes"].docs.sort_by { |d| d.date }.reverse : []
      deep_dives = docs.select { |d| d.data["kind"] == "deep-dive" }
      tils = docs.select { |d| d.data["kind"] == "til" }

      lines = [
        "# Notes | Adam Nguyen",
        "",
        "Lab notebook covering evaluation forensics, provenance-grounded retrieval, and distributed systems tooling. Sample starter entries framed around verified papers and systems; Atom feed at `/feed.xml`.",
        ""
      ]

      unless deep_dives.empty?
        lines << "## Deep Dives"
        lines << ""
        deep_dives.each do |doc|
          slug = doc.data["slug"] || doc.basename_without_ext
          lines << "- **#{doc.date.strftime('%b %Y')}** — [#{doc.data['title']}](/notes/#{slug}.md)"
          lines << "  #{doc.data['summary']}"
        end
        lines << ""
      end

      unless tils.empty?
        lines << "## Lab TILs"
        lines << ""
        tils.each do |doc|
          slug = doc.data["slug"] || doc.basename_without_ext
          lines << "- **#{doc.date.strftime('%b %Y')}** — [#{doc.data['title']}](/notes/#{slug}.md)"
          lines << "  #{doc.data['summary']}"
        end
        lines << ""
      end

      lines.join("\n")
    end

    def render_cv(site)
      cv = site.data.dig("cv", "cv") || {}
      sections = cv["sections"] || {}
      socials = site.data["socials"] || {}

      lines = [
        "# Curriculum Vitae | #{cv['name'] || 'Adam Nguyen'}",
        "",
        "M.S. Computer Science at UMD and Incoming AI Agentic/ML System Co-op at AMD. Redacted PDF: `/assets/pdf/Adam_Nguyen_Resume.pdf`.",
        "",
        "- **Focus**: Agentic harnesses, LLM serving, post-training/RL infrastructure, and verifiable evaluation",
        "- **Email**: #{cv['email'] || socials['email']}",
        "- **Location**: #{cv['location']}",
        "- **Website**: #{cv['website']}",
        "- **Profiles**: [GitHub](https://github.com/#{socials['github_username']}), [Google Scholar](https://scholar.google.com/citations?user=#{socials['scholar_userid']}), [Hugging Face](#{socials.dig('huggingface', 'url')}), [X](#{socials.dig('x', 'url')}), [LinkedIn](https://www.linkedin.com/in/#{socials['linkedin_username']})",
        ""
      ]

      if sections["Experience"]
        lines << "## Experience"
        lines << ""
        sections["Experience"].each do |exp|
          lines << "### #{exp['position']}, #{exp['company']}"
          lines << "*#{exp['start_date']} to #{exp['end_date']} | #{exp['location']}*"
          lines << exp["summary"] if exp["summary"] && !exp["summary"].empty?
          Array(exp["highlights"]).each { |h| lines << "- #{h}" }
          lines << ""
        end
      end

      if sections["Education"]
        lines << "## Education"
        lines << ""
        sections["Education"].each do |edu|
          highlights = Array(edu["highlights"]).join("; ")
          lines << "- **#{edu['studyType']} in #{edu['area']}**, #{edu['institution']} (*#{edu['start_date']} to #{edu['end_date']}*). #{highlights}"
        end
        lines << ""
      end

      if sections["Publications"]
        lines << "## Publications"
        lines << ""
        sections["Publications"].each do |pub|
          lines << "- *#{pub['title']}*, #{pub['publisher']}: #{pub['url']}"
        end
        lines << ""
      end

      if sections["Projects"]
        lines << "## Selected Projects"
        lines << ""
        sections["Projects"].each do |proj|
          head = proj["url"] ? "**#{proj['name']}** (#{proj['url']})" : "**#{proj['name']}**"
          lines << "- #{head}"
          Array(proj["highlights"]).each { |h| lines << "  - #{h}" }
        end
        lines << ""
      end

      if sections["Awards"]
        lines << "## Awards and Honors"
        lines << ""
        sections["Awards"].each do |award|
          lines << "- **#{award['title']}** (#{award['date']}, #{award['awarder']}): #{award['summary']}"
        end
        lines << ""
      end

      if sections["Skills"]
        lines << "## Skills"
        lines << ""
        sections["Skills"].each do |skill|
          lines << "- **#{skill['name']}**: #{skill['keywords']}"
        end
        Array(sections["Interests"]).each do |interest|
          lines << "- **#{interest['name']}**: #{interest['keywords']}"
        end
        lines << ""
      end

      lines.join("\n")
    end

    def render_colophon(_site)
      <<~MD
        # Now and Colophon | Adam Nguyen

        ## Now

        What is on my desk in College Park, MD:

        - **Studying**: M.S. in Computer Science at the University of Maryland (expected May 2028), focusing on agentic AI and multi-agent systems.
        - **Building**: Maintaining [PageGround](https://github.com/adamtrnguyen/pageground) in open source: five Inspect AI evaluation suites over SPDX-verified open-license documents, a containerized OpenEnv tiered write-through RL harness, and statistical reliability and Pareto tooling.
        - **Upcoming**: Incoming AI Agentic/ML System Co-op at AMD on [AMD Hyperloom](https://github.com/AMD-AGI/Hyperloom) (Jan to Aug 2027, San Jose, CA).
        - **Off-hours**: Homelab tinkering (Mac Studio, Mac mini, UGREEN NAS), personal retrieval tooling, reading philosophy, digital portrait painting, and poster and graphic design.

        ## Colophon

        This site is set on Steph Ango's Flexoki ink-and-paper palette: warm daylight rag paper in light mode and a quiet sepia lamp surface in dark mode, with a single forest teal accent reserved for links and keyboard focus. Headings use Newsreader, running prose uses Source Serif 4 at a calm book measure, and JetBrains Mono appears only for code, coordinates, and BibTeX blocks.

        Built with lean Jekyll 4.4, semantic HTML, a single compiled stylesheet, and vanilla ES modules with no client-side frameworks or card chrome. Machine-readable mirrors live at `/llms.txt`, `/llms-full.txt`, per-page `.md` alternates, and the Atom feed at `/feed.xml`.

        Keyboard shortcuts: `⌘K` or `/` jump palette; `g` then `h`, `p`, `l`, `n`, or `c` for rooms; `t` desk lamp; `p` pause canvas; `.` swarm inspector; `m` copy Markdown; `?` shortcuts.
      MD
    end

    def parse_include_args(raw)
      args = {}
      raw.scan(/(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/) do |k, dq, sq, bare|
        args[k] = dq || sq || bare
      end
      args
    end

    def html_table_to_markdown(html)
      rows = []
      html.scan(%r{<tr\b[^>]*>(.*?)</tr>}im) do |tr_match|
        cells = []
        tr_match.first.scan(%r{<(t[hd])\b[^>]*>(.*?)</\1>}im) do |tag, cell|
          text = cell.gsub(%r{<code>(.*?)</code>}im, '`\1`').gsub(/<[^>]+>/, "").gsub(/\s+/, " ").strip
          is_num = tr_match.first.include?('class="num"') && cell.match?(/\A[\d,.\-%+x]+\z/i)
          cells << [tag.downcase, text, is_num]
        end
        rows << cells unless cells.empty?
      end
      return "" if rows.empty?

      header = rows.first
      md = []
      md << "| #{header.map { |c| c[1] }.join(' | ')} |"
      sep = header.each_with_index.map do |_c, idx|
        col_is_num = rows[1..].any? && rows[1..].all? { |r| r[idx] && r[idx][1].match?(/\A[\d,.\-%+x]+\z/i) }
        col_is_num ? "---:" : "---"
      end
      md << "|#{sep.join('|')}|"
      rows[1..].each do |row|
        md << "| #{row.map { |c| c[1] }.join(' | ')} |"
      end
      md.join("\n")
    end

    def render_note(site, doc)
      pubs_by_id = (site.data["publications"] || []).each_with_object({}) { |p, h| h[p["id"]] = p }
      footnotes = []
      body = doc.content.dup

      body.gsub!(/\{%[- ]*include\s+sidenote\.html\s+(.*?)[- ]*%\}/m) do
        args = parse_include_args(Regexp.last_match(1))
        num = args["num"] || (footnotes.size + 1).to_s
        footnotes << [num, args["text"].to_s.strip]
        "[^#{num}]"
      end

      body.gsub!(/\{%[- ]*include\s+cite\.html\s+(.*?)[- ]*%\}/m) do
        args = parse_include_args(Regexp.last_match(1))
        pub = args["id"] ? pubs_by_id[args["id"]] : nil
        href = args["href"] || (pub && pub["url"]) || ""
        label = args["label"] || (pub && pub["short_title"]) || ""
        formatted = args["italic"] == "true" ? "*#{label}*" : label
        href.empty? ? formatted : "[#{formatted}](#{href})"
      end

      body.gsub!(%r{<table\b[^>]*>.*?</table>}im) { |tbl| html_table_to_markdown(tbl) }
      body.gsub!(%r{<figure\b[^>]*>.*?<figcaption>(.*?)</figcaption>.*?</figure>}im) do
        caption = Regexp.last_match(1).gsub(%r{<code>(.*?)</code>}im, '`\1`').gsub(/<[^>]+>/, "").gsub(/\s+/, " ").strip
        "> Figure: #{caption}"
      end

      lines = ["# #{doc.data['title']}", ""]
      lines << "*#{doc.data['repro_stamp']}*" if doc.data["repro_stamp"]
      lines << "" if doc.data["repro_stamp"]
      lines << body.strip

      unless footnotes.empty?
        lines << ""
        footnotes.each { |num, text| lines << "[^#{num}]: #{text}" }
      end

      lines << ""
      lines.join("\n")
    end
  end
end
